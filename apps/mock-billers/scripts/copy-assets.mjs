// Copies the files that tsc does not compile (the SQL schema) next to the build output.
import { cpSync } from 'node:fs';

cpSync('src/db/schema.sql', 'dist/db/schema.sql');
