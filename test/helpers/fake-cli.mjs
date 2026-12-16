// Stands in for dist/index.js in the Commands tests: prints its arguments,
// writes a line to stderr, and exits with 3 for `release`. `scan --root
// /slow` waits, so a test can stop it.
const args = process.argv.slice(2);
process.stdout.write(`args ${JSON.stringify(args)}\n`);
process.stderr.write(`stdin ${process.stdin.isTTY ? "tty" : "none"}\n`);
if (args[0] === "scan" && args.includes("/slow")) {
  process.stdout.write("waiting\n");
  setTimeout(() => {}, 60_000);
} else {
  process.exitCode = args[0] === "release" ? 3 : 0;
}
