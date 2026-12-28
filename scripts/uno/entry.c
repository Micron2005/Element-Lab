/* The compiler this is built with gives main another name and then loses it. */
extern int __main_argc_argv(int argc, char **argv);
int start(int argc, char **argv) { return __main_argc_argv(argc, argv); }

/* This compiler's choices depend on the order equal things come out of a sort. On a computer they keep their order; here they would not. */
#include <stdlib.h>
#include <string.h>
static void sort(char *a, char *spare, size_t n, size_t size, int (*than)(const void *, const void *)) {
  size_t half = n / 2, i = 0, j = half, k = 0;
  if (n < 2) return;
  sort(a, spare, half, size, than);
  sort(a + half * size, spare, n - half, size, than);
  while (i < half && j < n) {
    if (than(a + i * size, a + j * size) <= 0) memcpy(spare + k++ * size, a + i++ * size, size);
    else memcpy(spare + k++ * size, a + j++ * size, size);
  }
  while (i < half) memcpy(spare + k++ * size, a + i++ * size, size);
  memcpy(a, spare, k * size);
}
void qsort(void *a, size_t n, size_t size, int (*than)(const void *, const void *)) {
  char *spare = n > 1 ? malloc(n * size) : NULL;
  if (n < 2) return;
  if (!spare) abort();
  sort(a, spare, n, size, than);
  free(spare);
}
