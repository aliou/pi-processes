const chunk = Buffer.from("error one\nerror two\n".repeat(4096));

for (let index = 0; index < 480; index++) {
  process.stderr.write(chunk);
}
