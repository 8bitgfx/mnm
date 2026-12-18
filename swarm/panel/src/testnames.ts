// A test's or a lint problem's id, as a test runner prints it, in words somebody can read. Pure.

export interface Readable {
  /** What it checks, in words: "Link expires after use". */
  readonly text: string;
  /** Where it is, when that is worth knowing: a file, or the group it belongs to. Empty when not. */
  readonly where: string;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "test_link_expires", "linkExpires", "p3-link-reused" -> "link expires", "link reused". */
const words = (id: string) =>
  id
    .replace(/^(test|Test)(?=[_A-Z\s-]|$)_?/, "")
    .replace(/^p\d+[-_]/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const fileOf = (path: string) => path.replace(/\\/g, "/").replace(/^\.?\//, "");
const stem = (path: string) => fileOf(path).split("/").pop()!.replace(/(\.(test|spec))?\.[a-z]+$/i, "");

/** A name that already reads as a sentence stays as it is, with a capital. */
export function readable(id: string): Readable {
  const name = id.trim();
  // A lint or type problem: "src/a.ts: 'x' is never used".
  const problem = /^([^\s:]+\.[a-z]+): (.+)$/i.exec(name);
  if (problem) return { text: capital(problem[2]!.replace(/ \(\d+\)$/, "")), where: fileOf(problem[1]!) };
  // unittest: "test_x (tests.test_mail.TestMail.test_x)", or the dotted id alone.
  const unit = /^(\w+) \(([\w.]+)\)$/.exec(name) ?? /^((?:\w+\.)+)(test\w*)$/.exec(name);
  if (unit) {
    const [method, dotted] = name.includes(" (") ? [unit[1]!, unit[2]!] : [unit[2]!, unit[1]!];
    const module = dotted.split(".").find((p) => /^test_/.test(p));
    return { text: capital(words(method)), where: module ? `${words(module)} tests` : "" };
  }
  // pytest: "tests/test_a.py::TestA::test_x[case]".
  const py = /^([^:\s]+\.py)(?:::\w+)*::(\w+)(?:\[(.+)\])?$/.exec(name);
  if (py) return { text: capital(words(py[2]!)) + (py[3] ? ` (${py[3]})` : ""), where: fileOf(py[1]!) };
  // A whole test file: "tests/evil/p3-link-reused.test.mjs".
  if (/^[^\s]+\.[a-z]+$/i.test(name) && /[/\\]/.test(name)) return { text: capital(words(stem(name))), where: fileOf(name) };
  // Go and others: "TestLinkExpires", "test_link_expires".
  if (/^\w+$/.test(name) && /[_A-Z]/.test(name.slice(1))) return { text: capital(words(name)), where: "" };
  return { text: capital(name), where: "" };
}

/** "a, b and c". */
export const listed = (xs: ReadonlyArray<string>) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
