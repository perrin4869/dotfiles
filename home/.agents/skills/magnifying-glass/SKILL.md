---
name: magnifying-glass
description: Write code that survives their line-by-line review - sketch before writing, one unit per turn, and mutate every assertion before handing over. Use when the diff will be read closely, when review cost matters, or when writing tests, CI YAML or scripts they will not watch being written.
---

# Magnifying glass

Their standard is taste they apply while typing: "this looks off" arrives in the same
breath as the code. A generated diff has no such loop, so that friction lands on their
review instead. Three things move it earlier: sketch first, write one unit at a time,
prove every assertion can fail.

## Before writing

- Sketch the shape: names, signatures, the claim each test asserts, and the state each
  fixture needs. Ten lines, not a file.
- In the sketch, give two candidates for each helper and output name. A guessed name is
  spent three times: the guess, the correction, and every rename it forces.
- For every fixture value, name the input a real run receives that produces it. If
  nothing does, the state is unreachable: say so in the test instead of building it.
- A name that has to change, change in the sketch, not across review passes.

## While writing

- One unit per turn: a function, a test, or a file - and a turn's diff should fit on one
  screen.
- Read the whole file first, and grep the symbol you are changing; a new line often
  contradicts one ten lines above.
- A helper earns its place at two call sites. Inline the first.
- A sentence claiming behaviour needs a file:line or a test output that proves it. If you
  cannot point at one, delete the sentence.
- A destructive command targets a variable assigned the line above or an absolute path,
  never a bare name resolved against the caller's cwd; say which directory a script
  assumes.
- Assert what the next step consumes, not only what the file ends up holding: outputs,
  exit codes, the artifact another component reads.

## Prove it

- Mutate the exact thing an assertion asserts, and run that one test. If nothing can make
  it fail, it is worse than no test: it buys trust it does not have.
- Run the repository's lint and full suite, not the file you touched; a new file inherits
  rules a single-file run does not see.
- Report what is not proven: name each unproven part and why a glance suffices. An
  unbounded list of "boilerplate" is not a report.

## Handing over

- Give a map before the diff: what changed, what proves it, what to read first, and the
  diffstat. Flag anything past about 150 changed lines before writing more.
- After the last change, re-read every claim sentence - map, commit message, PR body, doc
  line - and delete any the final diff does not support. Drift happens because prose is
  written before the last fix.
- A correction is a rule: record it where the next session reads it, and apply it to the
  rest of the current diff before handing over.
