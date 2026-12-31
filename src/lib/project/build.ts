/**
 * Which build of the app this is. The value is put in when the app is built (see `env` in next.config.ts): the id of the commit where the host gives one, else the time of the build.
 * Where nothing was built, as in the tests, there is one name for all.
 */
export const APP_BUILD: string = process.env.APP_BUILD || "unbuilt";
