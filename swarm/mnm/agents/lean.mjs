// How everybody who writes code is told to write it: Ponytail by Dietrich Gebert, https://github.com/DietrichGebert/ponytail, at c018488.
// ponytail.md is the original. Code leaves out only what is for a person at a keyboard, never a rule for the code. To update, copy the new one over it.
//
// MIT License. Copyright (c) 2026 DietrichGebert
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
// following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
// Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
// CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
// SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import fs from "node:fs";

/** As a program that loads skills hands it over: without the lines on top that are for that program. */
const SKILL = fs.readFileSync(new URL("./ponytail.md", import.meta.url), "utf8").replace(/\r/g, "").replace(/^---\n[^]*?\n---\n+/, "")
  // Not for an AI in a team: how a person switches it on and off, its levels, and how to end a chat reply.
  .replace(/ End your reply with one or two lines:[^\n]*/, "").replace(/\nActive for the whole session[^\n]*\n/, "").replace(/\n## Levels\n[^]*$/, "").trim();
export const LEAN = `${SKILL}

(What was asked for is the job and the whole contract.)`;
