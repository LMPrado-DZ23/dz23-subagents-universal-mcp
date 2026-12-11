#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <limits.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

typedef int (*fstat_fn)(int, struct stat *);
static _Atomic int gate_used = 0;

int fstat(int fd, struct stat *out) {
  static fstat_fn real_fstat = NULL;
  if (real_fstat == NULL) real_fstat = (fstat_fn)dlsym(RTLD_NEXT, "fstat");
  if (real_fstat == NULL) {
    errno = ENOSYS;
    return -1;
  }

  const char *target = getenv("DZ23_HARDLINK_GATE_TARGET");
  const char *socket_path = getenv("DZ23_HARDLINK_GATE_SOCKET");
  if (target == NULL || socket_path == NULL || atomic_load(&gate_used)) {
    return real_fstat(fd, out);
  }

  char proc_path[64];
  char opened_path[PATH_MAX + 1];
  int path_size = snprintf(proc_path, sizeof(proc_path), "/proc/self/fd/%d", fd);
  if (path_size <= 0 || (size_t)path_size >= sizeof(proc_path)) return real_fstat(fd, out);
  ssize_t opened_size = readlink(proc_path, opened_path, PATH_MAX);
  if (opened_size < 0 || opened_size >= PATH_MAX) return real_fstat(fd, out);
  opened_path[opened_size] = '\0';
  if (strcmp(opened_path, target) != 0) return real_fstat(fd, out);

  int expected = 0;
  if (!atomic_compare_exchange_strong(&gate_used, &expected, 1)) return real_fstat(fd, out);

  int gate = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (gate < 0) return -1;
  struct sockaddr_un address;
  memset(&address, 0, sizeof(address));
  address.sun_family = AF_UNIX;
  size_t socket_len = strlen(socket_path);
  if (socket_len >= sizeof(address.sun_path)) {
    close(gate);
    errno = ENAMETOOLONG;
    return -1;
  }
  memcpy(address.sun_path, socket_path, socket_len + 1);
  if (connect(gate, (struct sockaddr *)&address, sizeof(address)) != 0) {
    int saved = errno;
    close(gate);
    errno = saved;
    return -1;
  }
  char ready = 'R';
  char release = 0;
  if (write(gate, &ready, 1) != 1 || read(gate, &release, 1) != 1 || release != 'G') {
    close(gate);
    errno = EIO;
    return -1;
  }
  close(gate);
  return real_fstat(fd, out);
}
