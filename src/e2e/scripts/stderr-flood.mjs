const chunk = Buffer.from("error one\nerror two\n".repeat(4096));

for (let index = 0; index < 160; index++) {
  process.stderr.write(chunk);
}
