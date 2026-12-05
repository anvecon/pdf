/**
 * Test instances: copies of the app that agents or developers run while testing
 * must not look like the user's own window. The main process decides once at
 * startup; the window title then starts with {@link TEST_TITLE_PREFIX}.
 */

/** Official product name (package.json `productName`). */
export const OFFICIAL_APP_NAME = 'ANVECON PDF'
/** Command-line flag that marks a test run. */
export const TEST_INSTANCE_FLAG = '--test-instance'
/** Not translated: a developer marker, identical in every language. */
export const TEST_TITLE_PREFIX = '[TEST] '

export interface TestInstanceInput {
  argv: readonly string[]
  env: Readonly<Record<string, string | undefined>>
  /** `app.getName()`: the productName of the package.json the app was started from. */
  appName: string
}

/**
 * True when any of these holds: the `--test-instance` flag, `ANVECON_TEST=1`,
 * an app name other than the official productName (a renamed copy), or a
 * `--user-data-dir` switch (separate settings).
 */
export function isTestInstance({ argv, env, appName }: TestInstanceInput): boolean {
  return (
    argv.includes(TEST_INSTANCE_FLAG) ||
    env.ANVECON_TEST === '1' ||
    appName !== OFFICIAL_APP_NAME ||
    argv.some((arg) => arg === '--user-data-dir' || arg.startsWith('--user-data-dir='))
  )
}

/** Window title of a test instance ("[TEST] sample.pdf — ANVECON PDF"); never doubles the prefix. */
export function testTitle(title: string): string {
  return title.startsWith(TEST_TITLE_PREFIX) ? title : TEST_TITLE_PREFIX + title
}
