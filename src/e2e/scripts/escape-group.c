#include <stdio.h>
#include <unistd.h>

static void write_pid_file(const char *name) {
  FILE *file = fopen(name, "w");
  fprintf(file, "%d\n", getpid());
  fclose(file);
}

int main(void) {
  setpgid(0, 0);
  if (fork() == 0) {
    setpgid(0, 0);
    write_pid_file("escape-child");
    pause();
  }
  write_pid_file("escape-leader");
  pause();
}
