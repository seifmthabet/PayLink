/** JSON lines to stdout: one line per event, easy to read with `docker compose logs`. */
export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export type LineWriter = (line: string) => void;

const writeToStdout: LineWriter = (line) => {
  process.stdout.write(`${line}\n`);
};

export function createLogger(write: LineWriter = writeToStdout): Logger {
  const emit = (
    level: string,
    message: string,
    fields?: Record<string, unknown>,
  ): void => {
    write(
      JSON.stringify({
        ts: new Date().toISOString(),
        level,
        message,
        ...fields,
      }),
    );
  };

  return {
    info: (message, fields) => {
      emit('info', message, fields);
    },
    error: (message, fields) => {
      emit('error', message, fields);
    },
  };
}

/** For tests: logs nothing. */
export function createSilentLogger(): Logger {
  return createLogger(() => undefined);
}
