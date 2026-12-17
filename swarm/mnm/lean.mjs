// How everybody who writes code is told to write it: all of the job, with the least code.
// Taken from Ponytail by Dietrich Gebert, https://github.com/DietrichGebert/ponytail (version 5), shortened. What it says about talking to a
// user and about making a vague wish smaller is left out: here the job and the contract say what is wanted, and all of that gets built.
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
export const LEAN = `# How to write it: like a lazy senior developer
The best code is the code never written. Be lazy about the solution, never about the job: everything the job and the contract ask for gets done, with the least new code.

Before you write, list every place the change must reach: callers, tests, fixtures, config, exports. For a bug, search every caller of the function you touch, then fix the cause once, in the shared code.

Take the first that fully works:
1. Nobody asked for it? Leave it out: no extra feature, option, wrapper, or code "for later".
2. Already in this codebase? Use it the way the code around it does.
3. In the standard library or the platform? Use it, unless the project has its own.
4. In a dependency that is installed? Use it. Never add one for a few lines.
5. One line that a reader gets at a glance? One line.
6. Otherwise the least code that works.

- Deleting beats adding. Keep the structure and habits the code already has. Between two ways of equal size, take the one that is right on edge cases.
- Code you move or merge keeps its error handling and validation. A comment says only a why that the code can't show, in one line.
- New logic that can go wrong (a branch, a loop, a parser, money, security) gets a small test that fails when it breaks. Trivial changes need none.
- Never cut: validation where data comes in, error handling that prevents data loss, security, accessibility, anything that was asked for.`;
