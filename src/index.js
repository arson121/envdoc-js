export { extractEnvVars } from "./extract.js";
export {
  collectSourceFiles,
  DEFAULT_IGNORED_DIRS,
  SOURCE_EXTENSIONS,
} from "./files.js";
export { scanProject } from "./project.js";
export {
  diffDotenv,
  getDotenvKeys,
  parseDotenv,
  syncDotenv,
} from "./dotenv.js";
