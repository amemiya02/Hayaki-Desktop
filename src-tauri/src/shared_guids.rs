// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

//! Notes that share a GUID, and the repair Check Database offers for them.
//!
//! Up to 0.6.2 every Note added in one session of the Add window got the same
//! GUID. An import tells Notes apart by nothing else, so a correction in a
//! package could be written into another Note.

use std::collections::HashMap;
use std::collections::HashSet;
use std::path::PathBuf;

use anki::backend::Backend;
use anki_proto::collection::OpChangesWithCount;
use anki_proto::generic;
use anki_proto::notes::NoteId;
use anki_proto::notes::UpdateNotesRequest;
use anki_proto::notetypes::NotetypeId;
use prost::Message;
use tauri::ipc::Response;
use tauri::AppHandle;

use crate::ankiconnect::calls;
use crate::ankiconnect::calls::Col;
use crate::profiles::blocking;

fn col(backend: &Backend) -> Col<'static> {
    Col { backend: backend.clone(), profile: String::new(), media_folder: PathBuf::new(), _held: None }
}

/// How many Notes have a GUID that another Note has too.
pub fn count(backend: &Backend) -> Result<u32, String> {
    let rows = col(backend).query(
        "SELECT coalesce(sum(n), 0) FROM (SELECT count() AS n FROM notes GROUP BY guid HAVING n > 1)",
        vec![],
    )?;
    serde_json::from_value(rows[0][0].clone()).map_err(|err| err.to_string())
}

/// Gives every Note that shares a GUID one of its own, as one undoable step
/// named `step`: all of them, or none when it fails.
///
/// None keeps the shared one. An import takes a GUID for the newest Note that has
/// it in the collection the package reaches. Where an earlier package went, that
/// can be another Note than the one that kept it here: the newest may have been
/// deleted here since, or not have been in that package. The one would then be
/// written over the other.
pub fn repair(backend: &Backend, step: &str) -> Result<OpChangesWithCount, String> {
    let col = col(backend);
    let notes = col
        .query("SELECT id, guid FROM notes", vec![])?
        .into_iter()
        .map(|row| serde_json::from_value(row.into()))
        .collect::<Result<Vec<(i64, String)>, _>>()
        .map_err(|err| err.to_string())?;
    let mut holders: HashMap<&str, u32> = HashMap::new();
    for (_, guid) in &notes {
        *holders.entry(guid).or_default() += 1;
    }
    let mut taken: HashSet<String> = holders.keys().map(|guid| guid.to_string()).collect();
    let mut changed = vec![];
    for (nid, _) in notes.iter().filter(|(_, guid)| holders[guid.as_str()] > 1) {
        let mut note = col.call(calls::GET_NOTE, NoteId { nid: *nid })?;
        let ntid = NotetypeId { ntid: note.notetype_id };
        note.guid = unused(&mut taken, || Ok(col.call(calls::NEW_NOTE, ntid)?.guid))?;
        changed.push(note);
    }
    // Repaired or deleted since they were counted: no step for nothing.
    if changed.is_empty() {
        return Ok(OpChangesWithCount::default());
    }
    let count = changed.len() as u32;
    // The core names a step after its first part. One that fails clears the undo queue, this part included.
    let first = col.call(calls::ADD_CUSTOM_UNDO_ENTRY, generic::String { val: step.into() })?;
    let changes = col.call(calls::UPDATE_NOTES, UpdateNotesRequest { notes: changed, skip_undo_entry: false })?;
    // Refused when something else cleared the queue in between; the Notes are saved all the same.
    let changes = col.call(calls::MERGE_UNDO_ENTRIES, first).unwrap_or(changes);
    Ok(OpChangesWithCount { count, changes: Some(changes) })
}

/// The first GUID from `make` that no Note has, which then counts as taken.
fn unused(taken: &mut HashSet<String>, mut make: impl FnMut() -> Result<String, String>) -> Result<String, String> {
    loop {
        let guid = make()?;
        if taken.insert(guid.clone()) {
            return Ok(guid);
        }
    }
}

#[tauri::command]
pub async fn shared_guids_count(app: AppHandle) -> Result<u32, String> {
    blocking(app, |core, session| {
        let _held = session.hold();
        count(&core.backend())
    })
    .await
}

/// Answers with an encoded `anki.collection.OpChangesWithCount`. Holding the
/// session keeps AnkiConnect from changing a Note between its read and its write.
#[tauri::command]
pub async fn shared_guids_repair(app: AppHandle, step: String) -> Result<Response, String> {
    blocking(app, move |core, session| {
        let _held = session.hold();
        repair(&core.backend(), &step).map(|done| Response::new(done.encode_to_vec()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use anki::services::BackendCollectionService;
    use anki_proto::backend::BackendError;
    use anki_proto::collection::OpChangesWithCount;
    use anki_proto::collection::OpenCollectionRequest;
    use anki_proto::collection::UndoStatus;
    use anki_proto::import_export::export_limit::Limit;
    use anki_proto::import_export::ExportAnkiPackageOptions;
    use anki_proto::import_export::ExportAnkiPackageRequest;
    use anki_proto::import_export::ExportLimit;
    use anki_proto::import_export::ImportAnkiPackageOptions;
    use anki_proto::import_export::ImportAnkiPackageRequest;
    use anki_proto::import_export::ImportResponse;
    use anki_proto::notes::AddNoteRequest;
    use anki_proto::notes::RemoveNotesRequest;
    use serde_json::Value;
    use tempfile::TempDir;

    use super::*;
    use crate::core::Core;

    const STEP: &str = "Give Notes Their Own IDs";

    /// A new collection in the real core, in a folder of its own.
    struct Collection {
        dir: TempDir,
        core: Core,
    }

    impl Collection {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
            std::fs::create_dir(path("media")).unwrap();
            let core = Core::new(vec!["en".into()]).unwrap();
            core.backend()
                .open_collection(OpenCollectionRequest {
                    collection_path: path("collection.anki2"),
                    media_folder_path: path("media"),
                    media_db_path: path("media.db2"),
                })
                .unwrap();
            Collection { dir, core }
        }

        /// As the Add window did up to 0.6.2: one new Note is read, and each Note added is a copy
        /// of it. They are a minute apart, and as after a sync.
        fn add_in_one_session(&self, fronts: &[&str]) -> Vec<i64> {
            let col = col(&self.core.backend());
            let ntid = col.call(calls::GET_NOTETYPE_ID_BY_NAME, generic::String { val: "Basic".into() }).unwrap();
            let read_once = col.call(calls::NEW_NOTE, ntid).unwrap();
            let mut ids = vec![];
            for (minute, front) in fronts.iter().enumerate() {
                let note = anki_proto::notes::Note { fields: vec![front.to_string(), "".into()], tags: vec!["tag".into()], ..read_once.clone() };
                let nid = col.call(calls::ADD_NOTE, AddNoteRequest { note: Some(note), deck_id: 1 }).unwrap().note_id;
                self.sql(&format!("UPDATE notes SET mod = {}, usn = 5 WHERE id = {nid}", 1_700_000_000 + 60 * minute));
                ids.push(nid);
            }
            ids
        }

        fn sql(&self, sql: &str) -> Vec<Vec<Value>> {
            col(&self.core.backend()).query(sql, vec![]).unwrap()
        }

        /// One column of `notes`, oldest Note first.
        fn notes(&self, column: &str) -> Vec<String> {
            let rows = self.sql(&format!("SELECT CAST({column} AS text) FROM notes ORDER BY id"));
            rows.iter().map(|row| row[0].as_str().unwrap().into()).collect()
        }

        fn fronts(&self) -> Vec<String> {
            self.notes("sfld")
        }

        /// A method by the numbers it has in Anki 26.09.4: 3 is CollectionService, 25 NotesService, 39 ImportExportService.
        fn run<O: Message + Default>(&self, service: u32, method: u32, input: impl Message) -> O {
            match self.core.backend().run_service_method(service, method, &input.encode_to_vec()) {
                Ok(output) => O::decode(output.as_slice()).unwrap(),
                Err(error) => panic!("{}", BackendError::decode(error.as_slice()).unwrap().message),
            }
        }

        fn undo_status(&self) -> UndoStatus {
            self.run(3, 7, generic::Empty {})
        }

        fn repair(&self) -> Result<OpChangesWithCount, String> {
            repair(&self.core.backend(), STEP)
        }

        fn shared(&self) -> u32 {
            count(&self.core.backend()).unwrap()
        }

        fn export(&self, name: &str) -> String {
            let out_path = self.dir.path().join(name).to_string_lossy().into_owned();
            let limit = ExportLimit { limit: Some(Limit::WholeCollection(generic::Empty {})) };
            let options = ExportAnkiPackageOptions::default();
            let _: generic::UInt32 =
                self.run(39, 4, ExportAnkiPackageRequest { out_path: out_path.clone(), options: Some(options), limit: Some(limit) });
            out_path
        }

        /// Imports with Anki's own options. How many Notes were new, updated and already there.
        fn import(&self, package_path: &str) -> [usize; 3] {
            let options = ImportAnkiPackageOptions::default();
            let request = ImportAnkiPackageRequest { package_path: package_path.into(), options: Some(options) };
            let log = self.run::<ImportResponse>(39, 2, request).log.unwrap();
            [log.new.len(), log.updated.len(), log.duplicate.len()]
        }

        fn remove(&self, nid: i64) {
            let _: OpChangesWithCount = self.run(25, 7, RemoveNotesRequest { note_ids: vec![nid], card_ids: vec![] });
        }

        /// The ID, the front and the number of reviews of every Note, oldest first.
        fn learned(&self) -> Vec<(i64, String, i64)> {
            let rows = self.sql("SELECT n.id, n.sfld, c.reps FROM notes n JOIN cards c ON c.nid = n.id ORDER BY n.id");
            rows.into_iter().map(|row| serde_json::from_value(row.into()).unwrap()).collect()
        }

        /// Gives each Note a number of reviews no other has, so that a history under another text shows.
        fn study(&self) -> Vec<(i64, String, i64)> {
            self.sql("UPDATE cards SET type = 2, queue = 2, ivl = 30, reps = 10 + (SELECT count() FROM notes WHERE id < nid)");
            self.learned()
        }

        /// The person corrects the front of a Note.
        fn correct(&self, nid: i64, front: &str) {
            let col = col(&self.core.backend());
            let mut note = col.call(calls::GET_NOTE, NoteId { nid }).unwrap();
            note.fields[0] = front.into();
            let _ = col.call(calls::UPDATE_NOTES, UpdateNotesRequest { notes: vec![note], skip_undo_entry: false }).unwrap();
            // Later than the repair, which may have run in this very second.
            self.sql(&format!("UPDATE notes SET mod = mod + 60 WHERE id = {nid}"));
        }
    }

    #[test]
    fn a_collection_without_shared_guids_has_nothing_to_repair() {
        let home = Collection::new();
        assert_eq!(home.shared(), 0, "an empty one");
        home.add_in_one_session(&["one"]);
        home.add_in_one_session(&["two"]);
        assert_eq!(home.shared(), 0);
    }

    #[test]
    fn every_note_that_shares_a_guid_gets_its_own() {
        let home = Collection::new();
        home.add_in_one_session(&["one", "two", "three"]);
        home.add_in_one_session(&["alone"]);
        home.add_in_one_session(&["four", "five"]);
        let before = home.notes("guid");
        assert_eq!(home.shared(), 5, "the one that is alone with its GUID does not count");

        let done = home.repair().unwrap();

        assert_eq!(done.count, 5);
        let after = home.notes("guid");
        let as_before: Vec<bool> = after.iter().map(|guid| before.contains(guid)).collect();
        assert_eq!(as_before, [false, false, false, true, false, false], "only the one that is alone keeps it");
        assert_eq!(after.iter().collect::<HashSet<_>>().len(), 6, "{after:?}");
        assert_eq!(home.shared(), 0, "a second check finds none");
        assert_eq!(home.repair().unwrap(), OpChangesWithCount::default(), "and a second repair does nothing");
    }

    /// Everything a repair must leave as it is.
    fn untouched(home: &Collection) -> Vec<Vec<Vec<Value>>> {
        [
            "SELECT id, mid, tags, flds, sfld, csum, flags, data FROM notes ORDER BY id",
            "SELECT * FROM cards ORDER BY id",
            "SELECT * FROM revlog",
            "SELECT * FROM graves",
            "SELECT tag, usn FROM tags",
            "SELECT id, mtime_secs, usn FROM decks",
            "SELECT id, mtime_secs, usn FROM notetypes",
            // A new `scm` would ask for a full sync.
            "SELECT scm, usn FROM col",
        ]
        .map(|sql| home.sql(sql))
        .into()
    }

    #[test]
    fn only_the_guid_changes_and_a_normal_sync_sends_it() {
        let home = Collection::new();
        home.add_in_one_session(&["one", "two"]);
        home.add_in_one_session(&["alone"]);
        home.sql("UPDATE cards SET type = 2, queue = 2, due = 40, ivl = 30, factor = 2300, reps = 7, usn = 5");
        home.sql("INSERT INTO revlog VALUES (1, 1, 5, 3, 30, 12, 2300, 4000, 1)");
        let before = untouched(&home);

        let changes = home.repair().unwrap().changes.unwrap();

        assert_eq!(untouched(&home), before);
        assert_eq!(home.notes("usn"), ["-1", "-1", "5"], "the sync sends the changed ones");
        let now = home.sql("SELECT CAST(strftime('%s') AS int)")[0][0].as_i64().unwrap();
        let recent: Vec<bool> = home.notes("mod").iter().map(|time| (now - time.parse::<i64>().unwrap()).abs() < 60).collect();
        assert_eq!(recent, [true, true, false]);
        assert!(changes.note && !changes.card && !changes.study_queues, "{changes:?}");
    }

    #[test]
    fn it_is_one_step_that_undo_takes_back() {
        let home = Collection::new();
        home.add_in_one_session(&["one", "two", "three"]);
        let rows = "SELECT * FROM notes ORDER BY id";
        let before = home.sql(rows);
        assert_eq!(home.repair().unwrap().count, 3);
        let after = home.sql(rows);

        assert_eq!(home.undo_status().undo, STEP);
        let _: generic::Empty = home.run(3, 8, generic::Empty {});
        assert_eq!(home.sql(rows), before);
        assert_eq!(home.undo_status().undo, "", "there is no second step");

        let _: generic::Empty = home.run(3, 9, generic::Empty {});
        assert_eq!(home.sql(rows), after);
    }

    #[test]
    fn a_failure_changes_nothing_and_leaves_no_step() {
        let home = Collection::new();
        let ids = home.add_in_one_session(&["one", "two", "three"]);
        // The last one is refused, after the others are written.
        home.sql(&format!(
            "CREATE TEMP TRIGGER refuse BEFORE UPDATE ON notes WHEN new.id = {} BEGIN SELECT raise(ABORT, 'refused'); END",
            ids[2]
        ));
        let rows = "SELECT * FROM notes ORDER BY id";
        let before = home.sql(rows);

        let error = home.repair().unwrap_err();

        assert!(error.contains("refused"), "{error}");
        assert_eq!(home.sql(rows), before);
        assert_eq!(home.undo_status().undo, "");
        home.sql("DROP TRIGGER refuse");
        assert_eq!(home.repair().unwrap().count, 3, "and it can be tried again");
    }

    #[test]
    fn a_guid_some_note_has_is_never_given() {
        let mut taken = HashSet::from(["a".to_string(), "b".to_string()]);
        let mut made = ["b", "a", "c", "c", "d"].into_iter();
        let mut next = || unused(&mut taken, || Ok(made.next().unwrap().into()));
        assert_eq!(next(), Ok("c".into()));
        assert_eq!(next(), Ok("d".into()), "nor one that was just given");
    }

    /// Exports three Notes of one session, corrects one and imports the file again elsewhere.
    fn corrected_elsewhere(which: usize, repaired: bool) -> Vec<String> {
        let (home, elsewhere) = (Collection::new(), Collection::new());
        let ids = home.add_in_one_session(&["one", "two", "three"]);
        if repaired {
            assert_eq!(home.repair().unwrap().count, 3);
        }
        assert_eq!(elsewhere.import(&home.export("first.apkg")), [3, 0, 0]);
        home.correct(ids[which], "corrected");
        assert_eq!(elsewhere.import(&home.export("second.apkg")), [0, 1, 2]);
        elsewhere.fronts()
    }

    #[test]
    fn a_correction_reaches_the_right_note_after_the_repair() {
        assert_eq!(corrected_elsewhere(0, false), ["one", "two", "corrected"], "the fault");
        assert_eq!(corrected_elsewhere(0, true), ["corrected", "two", "three"]);
        assert_eq!(corrected_elsewhere(1, true), ["one", "corrected", "three"]);
        assert_eq!(corrected_elsewhere(2, true), ["one", "two", "corrected"]);
    }

    /// The first half of what the dialog says before the click. The Notes of an earlier package still
    /// share their GUID, so the core takes each for the newest Note that has it.
    #[test]
    fn where_an_earlier_package_was_imported_the_next_ones_add_the_notes_again_and_change_none() {
        for (situation, gone_here, gone_there) in [
            ("the same Notes in both", None, None),
            ("the newest was not in the earlier package", None, Some(2)),
            ("the newest was deleted here since", Some(2), None),
            ("the oldest was deleted here since", Some(0), None),
        ] {
            let (home, elsewhere) = (Collection::new(), Collection::new());
            let mut ids = home.add_in_one_session(&["one", "two", "three"]);
            elsewhere.import(&home.export("earlier.apkg"));
            if let Some(which) = gone_there {
                elsewhere.remove(ids[which]);
            }
            if let Some(which) = gone_here {
                home.remove(ids.remove(which));
            }
            let there = elsewhere.study();
            // What was there is as it was, text and history, and the rest are the Notes from here.
            let check = |after: &str| {
                let (old, new): (Vec<_>, Vec<_>) = elsewhere.learned().into_iter().partition(|(nid, ..)| there.iter().any(|(old, ..)| old == nid));
                assert_eq!(old, there, "{situation}, {after}");
                let mut fronts: Vec<String> = new.into_iter().map(|(_, front, _)| front).collect();
                let mut here = home.fronts();
                fronts.sort();
                here.sort();
                assert_eq!(fronts, here, "{situation}, {after}");
            };

            let _ = home.repair().unwrap();
            let next = elsewhere.import(&home.export("next.apkg"));
            check("after the next package");
            assert_eq!(next, [ids.len(), 0, 0], "{situation}");

            for nid in &ids {
                home.correct(*nid, &format!("{nid} corrected"));
                assert_eq!(elsewhere.import(&home.export("corrected.apkg")), [0, 1, ids.len() - 1], "{situation}");
                check("after a correction");
            }
        }
    }

    /// The second half: an earlier package comes back, with a correction made elsewhere or as it was.
    #[test]
    fn an_earlier_package_imported_here_adds_the_notes_again_and_changes_none() {
        for corrected in [true, false] {
            let (home, elsewhere) = (Collection::new(), Collection::new());
            let ids = home.add_in_one_session(&["one", "two", "three"]);
            elsewhere.import(&home.export("earlier.apkg"));
            let _ = home.repair().unwrap();
            let here = home.study();
            if corrected {
                elsewhere.correct(ids[0], "corrected");
            }
            let added = home.import(&elsewhere.export("back.apkg"));
            let mut notes = home.learned();
            notes.retain(|(nid, ..)| ids.contains(nid));
            assert_eq!(notes, here, "corrected: {corrected}");
            assert_eq!(added, [3, 0, 0], "corrected: {corrected}");
            assert_eq!(home.shared(), 3, "those that came share their GUID, and a check offers it again");
        }
    }
}
