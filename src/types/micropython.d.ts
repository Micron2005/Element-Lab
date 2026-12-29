/** MicroPython itself, for the tests only. */
declare module "@micropython/micropython-webassembly-pyscript/micropython.mjs" {
  export const loadMicroPython: (options: { stdout: (line: string) => void; linebuffer?: boolean }) => Promise<{ runPython: (code: string) => unknown }>;
}
