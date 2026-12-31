// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { parseSync } from "vite";

/**
 * Reads the app's code for src/lib/conventions.test.ts with the parser that
 * builds it, so that a check sees what the code says and not how it is laid out.
 */
export interface Node {
  type: string;
  start: number;
  end: number;
  parent?: Node;
  [field: string]: any;
}

export interface Source {
  file: string;
  text: string;
  /** The text with every comment blanked, so an index is still the same place. */
  code: string;
  /** The text with everything but the comments blanked. */
  comments: string;
  nodes: Node[];
}

const programs = new Map<string, Node>();

export const children = (node: Node): Node[] =>
  Object.entries(node).flatMap(([field, value]) => (field === "parent" ? [] : [value].flat().filter((child) => typeof child?.type === "string")));

/** `file` is a path under src; imports of it are found by that. */
export function parse(file: string, text: string): Source {
  const { program, comments: spans, errors } = parseSync(file, text, { preserveParens: false });
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  const nodes: Node[] = [];
  const visit = (node: Node, parent?: Node) => {
    node.parent = parent;
    nodes.push(node);
    for (const child of children(node)) visit(child, node);
  };
  visit(program as unknown as Node);
  nodes[0].file = file;
  programs.set(file, nodes[0]);

  const blank = (part: string) => part.replace(/[^\n]/g, " ");
  let [code, comments, end] = ["", "", 0];
  for (const span of [...spans, { start: text.length, end: text.length }]) {
    const [between, comment] = [text.slice(end, span.start), text.slice(span.start, span.end)];
    code += between + blank(comment);
    comments += blank(between) + comment;
    end = span.end;
  }
  return { file, text, code, comments, nodes };
}

/** The path under src that `file` imports as `spec`, without its extension; "" for a package. */
export function importPath(spec: string, file: string): string {
  if (spec.startsWith("@/")) return spec.slice(2);
  return spec.startsWith(".") ? new URL(spec, `file:///${file}`).pathname.slice(1) : "";
}

const isFunction = (node: Node) => /Function/.test(node.type) && !!node.body;

/** `x as T`, `x!` and `a?.b` are what they hold. */
const bare = (node: Node): Node => (/^(?:TS(?:As|Satisfies|NonNull)Expression|ChainExpression|JSXExpressionContainer)$/.test(node.type) ? bare(node.expression) : node);

/** The `b` of `a.b` and `a["b"]`. */
export const memberName = (node: Node): string => (node.computed ? node.property.value : node.property.name);

/** The names a declaration, parameter or pattern introduces. */
function names(node: Node | null | undefined): string[] {
  if (!node) return [];
  if (node.type === "Identifier") return [node.name];
  if (node.properties) return node.properties.flatMap((property: Node) => names(property.value ?? property.argument));
  if (node.elements) return node.elements.flatMap(names);
  return names(node.local ?? node.id ?? node.left ?? node.argument ?? node.parameter);
}

function declarationsIn(scope: Node): Node[] {
  const statements: Node[] = [scope.body, scope.cases?.flatMap((each: Node) => each.consequent), scope.init, scope.left].flat();
  return [
    ...(scope.params ?? []),
    ...(scope.param ? [scope.param] : []),
    ...statements
      .map((statement) => statement?.declaration ?? statement)
      .filter((statement) => /Declaration$/.test(statement?.type) && !/^Export/.test(statement.type))
      .flatMap((statement) => statement.declarations ?? statement.specifiers ?? [statement]),
  ];
}

/** What declares `name` where `from` uses it: a function, parameter, variable or import. Nothing for a global. */
export function declarationOf(name: string, from: Node): Node | undefined {
  for (let scope = from.parent; scope; scope = scope.parent) {
    const found = declarationsIn(scope).find((declaration) => names(declaration).includes(name));
    if (found) return found;
  }
  return undefined;
}

/** Whether an identifier stands for a value, and does not name a field or an export. */
export const isReference = (node: Node): boolean =>
  node.type === "Identifier" && !["property", "key", "id", "imported", "exported", "label"].some((field) => node.parent?.[field] === node && !node.parent.computed);

/** What an expression can turn out to be: either side of a condition, and what a name was set to, in this file or the one it comes from. */
export function outcomes(expression: Node | null | undefined): Node[] {
  if (!expression) return [];
  const node = bare(expression);
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap(outcomes);
  if (node.type === "LogicalExpression") return [node.left, node.right].flatMap(outcomes);
  if (node.type !== "Identifier") return [node];
  let declaration = declarationOf(node.name, node);
  if (declaration?.type === "ImportSpecifier") {
    const { imported, parent } = declaration;
    let from = parent!;
    while (from.parent) from = from.parent;
    const path = importPath(parent!.source.value, from.file);
    const program = [".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => programs.get(path + end)).find(Boolean);
    declaration = program && declarationsIn(program).find((each) => names(each).includes(imported.name));
  }
  if (declaration?.type === "VariableDeclarator") return declaration.id.type === "Identifier" ? outcomes(declaration.init) : [];
  return declaration ? [declaration] : [];
}

/** The functions an expression can turn out to be, also through useCallback(fn) and through a function that returns one. */
export const functionsOf = (expression: Node | null | undefined): Node[] =>
  outcomes(expression).flatMap((node) => {
    if (isFunction(node)) return [node];
    if (node.type !== "CallExpression") return [];
    return [...node.arguments.flatMap(functionsOf), ...functionsOf(node.callee).flatMap((made) => (isFunction(made.body) ? [made.body] : []))];
  });

const UNKNOWN = Symbol("only known when the app runs");

/**
 * The calls and assignments an event handler gets to when it is handed `event`,
 * calls on the event itself aside. It follows the handler as the browser would;
 * a condition on anything but the event goes both ways.
 */
export function actions(handler: Node, event: Record<string, unknown>): Set<Node> {
  const reached = new Set<Node>();
  const values = new Map<Node, unknown>();
  const calling: { fn: Node; returned: unknown[] }[] = [];

  const member = (object: unknown, name: string): unknown => {
    if (object !== event) return UNKNOWN;
    return name === "nativeEvent" ? event : name in event ? event[name] : UNKNOWN;
  };

  function call(fn: Node, given: unknown[]): unknown {
    if (calling.some((outer) => outer.fn === fn)) return UNKNOWN;
    const returned: unknown[] = [];
    calling.push({ fn, returned });
    fn.params.forEach((param: Node, i: number) => values.set(param, given[i]));
    if (fn.body.type !== "BlockStatement") returned.push(evaluate(fn.body));
    else if (!run(fn.body)) returned.push(undefined);
    calling.pop();
    return returned.length === 1 ? returned[0] : UNKNOWN;
  }

  function evaluate(expression: Node | null | undefined): unknown {
    if (!expression) return undefined;
    const node = bare(expression);
    if (isFunction(node)) return UNKNOWN;
    switch (node.type) {
      case "Literal":
        return node.value;
      case "Identifier": {
        const declaration = declarationOf(node.name, node);
        if (!declaration || !values.has(declaration)) {
          const constant = declaration?.parent?.kind === "const" && /^(?:Literal|ArrayExpression)$/.test(declaration.init?.type);
          return constant ? evaluate(declaration.init) : UNKNOWN;
        }
        const pattern: Node = declaration.id ?? declaration;
        if (pattern.type === "Identifier") return values.get(declaration);
        const field = pattern.properties?.find((each: Node) => each.value?.name === node.name);
        return field ? member(values.get(declaration), field.key.name) : UNKNOWN;
      }
      case "MemberExpression":
        return member(evaluate(node.object), memberName(node));
      case "ArrayExpression": {
        const items = node.elements.map(evaluate);
        return items.includes(UNKNOWN) ? UNKNOWN : items;
      }
      case "UnaryExpression": {
        const value = evaluate(node.argument);
        return node.operator === "!" && value !== UNKNOWN ? !value : UNKNOWN;
      }
      case "BinaryExpression": {
        const [left, right] = [evaluate(node.left), evaluate(node.right)];
        if (left === UNKNOWN || right === UNKNOWN || !/^[!=]==?$/.test(node.operator)) return UNKNOWN;
        return (left === right) === node.operator.startsWith("=");
      }
      case "LogicalExpression": {
        if (node.operator === "??") break;
        const settles = (value: unknown) => value !== UNKNOWN && !value === (node.operator === "&&");
        const left = evaluate(node.left);
        if (settles(left)) return left;
        const right = evaluate(node.right);
        return left !== UNKNOWN || settles(right) ? right : UNKNOWN;
      }
      case "ConditionalExpression": {
        const test = evaluate(node.test);
        if (test !== UNKNOWN) return evaluate(test ? node.consequent : node.alternate);
        break;
      }
      case "CallExpression": {
        const given: unknown[] = node.arguments.map(evaluate);
        const callee = bare(node.callee);
        if (callee.type === "MemberExpression") {
          const object: any = evaluate(callee.object);
          const known = typeof object === "string" || object instanceof Array;
          if (object === event) return UNKNOWN;
          if (known && !given.includes(UNKNOWN)) return (object as any)[memberName(callee)]?.(...given);
        } else if (given.some((value) => value !== UNKNOWN)) {
          const fn = outcomes(callee).find(isFunction);
          if (fn) return call(fn, given);
        }
        reached.add(node);
        return UNKNOWN;
      }
      case "NewExpression":
      case "AssignmentExpression":
      case "UpdateExpression":
        reached.add(node);
    }
    children(node).forEach(evaluate);
    return UNKNOWN;
  }

  /** Runs a statement, and says when the one after it is not reached. */
  function run(node: Node | null | undefined): "return" | "break" | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "BlockStatement":
        return runAll(node.body);
      case "ReturnStatement":
      case "ThrowStatement":
        calling.at(-1)!.returned.push(evaluate(node.argument));
        return "return";
      case "BreakStatement":
      case "ContinueStatement":
        return "break";
      case "IfStatement": {
        const test = evaluate(node.test);
        if (test !== UNKNOWN) return run(test ? node.consequent : node.alternate);
        const ends = [run(node.consequent), run(node.alternate)];
        return ends[0] && ends[1];
      }
      case "SwitchStatement": {
        const on = evaluate(node.discriminant);
        const tests: unknown[] = node.cases.map((each: Node) => each.test && evaluate(each.test));
        if (on === UNKNOWN || tests.includes(UNKNOWN)) {
          for (const each of node.cases) runAll(each.consequent);
          return undefined;
        }
        const first = tests.includes(on) ? tests.indexOf(on) : tests.indexOf(null);
        const end = first < 0 ? undefined : runAll(node.cases.slice(first).flatMap((each: Node) => each.consequent));
        return end === "return" ? end : undefined;
      }
      case "VariableDeclaration":
        for (const each of node.declarations) {
          const value = evaluate(each.init);
          if (node.kind === "const") values.set(each, value);
        }
        return undefined;
    }
    for (const child of children(node)) /Statement$|^VariableDeclaration$/.test(child.type) ? run(child) : evaluate(child);
    return undefined;
  }

  function runAll(statements: Node[]): "return" | "break" | undefined {
    for (const statement of statements) {
      const end = run(statement);
      if (end) return end;
    }
    return undefined;
  }

  call(handler, [event]);
  return reached;
}
