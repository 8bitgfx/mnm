// The React Compiler in plain JavaScript, for computers that block the native one (Windows Application Control).
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const babel = require("@babel/core");
const compiler = require.resolve("babel-plugin-react-compiler");

// It can't read tag`a ${b}`, so write that as the call it stands for: tag(strings, b).
const taggedCalls = ({ types: t }) => ({
  visitor: {
    Program(program) {
      program.traverse({
        TaggedTemplateExpression(p) {
          const { tag, quasi } = p.node;
          const id = program.scope.generateUidIdentifier("strings");
          const list = (k) => t.arrayExpression(quasi.quasis.map((q) => t.stringLiteral(q.value[k] ?? "")));
          program.unshiftContainer("body", t.variableDeclaration("const", [
            t.variableDeclarator(id, t.callExpression(t.memberExpression(t.identifier("Object"), t.identifier("assign")), [
              list("cooked"), t.objectExpression([t.objectProperty(t.identifier("raw"), list("raw"))]),
            ])),
          ]));
          p.replaceWith(t.callExpression(tag, [t.cloneNode(id), ...quasi.expressions]));
        },
      });
    },
  },
});

export function mnmReactCompiler() {
  const log = process.env.MNM_COMPILER_LOG;
  const logger = log && { logEvent: (file, e) => e.kind !== "CompileSuccess" && fs.appendFileSync(log, `${file} ${e.fnLoc?.start.line} ${(e.detail?.options ?? e.detail)?.reason}\n`) };
  return {
    name: "mnm:react-compiler", enforce: "pre", apply: "build",
    async transform(code, id) {
      const file = id.split("?")[0];
      if (file.includes("node_modules") || !/\.tsx?$/.test(file) || !/\buse[A-Z]|<[A-Za-z]/.test(code)) return null;
      const base = { filename: file, babelrc: false, configFile: false, sourceMaps: true, parserOpts: { plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"] } };
      const calls = await babel.transformAsync(code, { ...base, plugins: [taggedCalls] });
      const out = await babel.transformAsync(calls.code, { ...base, inputSourceMap: calls.map, plugins: [[compiler, { target: "19", panicThreshold: "none", ...(logger ? { logger } : {}) }]] });
      return { code: out.code, map: out.map };
    },
  };
}
