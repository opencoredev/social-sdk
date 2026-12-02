// Loaded with --import by scripts/test-node.mjs. With --experimental-test-isolation=none, Node
// drops the error of a test file that throws while loading once it has registered a test. A module
// that failed to evaluate rejects again with the same error when imported, so importing each file
// after the run surfaces that error and fails the process.
import { after } from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const files = JSON.parse(process.env.SOCIAL_SDK_TEST_FILES ?? "[]");

after(async () => {
  for (const file of files)
    await import(pathToFileURL(resolve(file)).href).catch((error) => {
      process.exitCode = 1;
      console.error(
        `# ${file} threw while loading: ${error instanceof Error ? error.stack : error}`,
      );
    });
});
