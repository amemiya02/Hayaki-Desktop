// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

//! Shared RFC-6890 network address classification for SSRF and navigation guards.

use std::net::IpAddr;
use std::net::Ipv4Addr;

/// Whether `ip` is globally routable on the public internet (rejects loopback,
/// private, link-local, CGNAT, benchmarking, reserved, documentation, multicast,
/// unspecified, unique-local, site-local, NAT64-to-nonpublic, and IPv4-mapped /
/// IPv4-compatible non-public addresses).
pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_documentation()
                || a == 0 // 0.0.0.0/8 "this network"
                || (a == 100 && (b & 0xc0) == 64) // 100.64.0.0/10 shared/CGNAT
                || (a == 192 && b == 0 && c == 0) // 192.0.0.0/24 IETF protocol assignments
                || (a == 198 && (b & 0xfe) == 18) // 198.18.0.0/15 benchmarking
                || a >= 240) // 240.0.0.0/4 reserved + 255.255.255.255
        }
        IpAddr::V6(v6) => {
            // Covers both IPv4-mapped (::ffff:a.b.c.d) AND deprecated IPv4-compatible (::a.b.c.d).
            if let Some(v4) = v6.to_ipv4() {
                return is_public_ip(v4.into());
            }
            let segments = v6.segments();
            // Well-known NAT64 prefix 64:ff9b::/96 and local-use 64:ff9b:1::/48.
            if segments[..6] == [0x0064, 0xff9b, 0, 0, 0, 0]
                || (segments[0] == 0x0064 && segments[1] == 0xff9b && segments[2] == 1)
            {
                let [.., a, b, c, d] = v6.octets();
                return is_public_ip(Ipv4Addr::new(a, b, c, d).into());
            }
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (segments[0] & 0xfe00) == 0xfc00 // fc00::/7 unique local
                || (segments[0] & 0xffc0) == 0xfe80 // fe80::/10 link-local
                || (segments[0] & 0xffc0) == 0xfec0 // fec0::/10 deprecated site-local
                || (segments[0] == 0x2001 && segments[1] == 0x0db8) // documentation
                || (segments[0] == 0x0100 && segments[1] == 0 && segments[2] == 0 && segments[3] == 0))
        }
    }
}

/// Whether `host` names this machine or a non-public IP literal.
pub fn is_local_or_private_host(host: &str) -> bool {
    let trimmed = host.trim_start_matches('[').trim_end_matches(']');
    let lower = trimmed.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".localhost.") {
        return true;
    }
    if let Ok(ip) = trimmed.parse::<IpAddr>() {
        return !is_public_ip(ip);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_all_non_public_ipv4_and_ipv6_ssrf_vectors() {
        let blocked = [
            "127.0.0.1",
            "0.0.0.0",
            "0.1.2.3",
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254", // AWS/GCP metadata
            "100.64.0.1",      // CGNAT
            "100.127.255.254",
            "192.0.0.1",
            "198.18.0.1",
            "224.0.0.1",
            "240.0.0.1",
            "255.255.255.255",
            "::1",
            "::",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
            "::127.0.0.1",              // IPv4-compatible
            "64:ff9b::127.0.0.1",       // NAT64 -> loopback
            "64:ff9b::169.254.169.254", // NAT64 -> metadata
            "64:ff9b:1::10.0.0.1",      // local-use NAT64
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "fec0::1",
            "2001:db8::1",
            "100::1",
            "ff02::1",
            "localhost",
            "sub.localhost",
            "[::1]",
            "[64:ff9b::127.0.0.1]",
        ];
        for host in blocked {
            assert!(
                is_local_or_private_host(host),
                "SSRF vector must be blocked: {host}"
            );
        }

        let public = [
            "1.1.1.1",
            "8.8.8.8",
            "93.184.216.34",
            "2606:4700:4700::1111",
            "64:ff9b::8.8.8.8",
            "example.com",
        ];
        for host in public {
            assert!(
                !is_local_or_private_host(host),
                "public host must be allowed: {host}"
            );
        }
    }
}
