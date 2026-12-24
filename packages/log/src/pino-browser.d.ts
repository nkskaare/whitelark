// pino's browser build ships without types of its own; this is what browser.ts uses of it.
declare module 'pino/browser.js' {
  type Options = {
    level: string;
    messageKey: string;
    browser: {
      write: (line: object) => void;
      formatters: { level: (label: string) => object };
    };
  };
  const pino: (options: Options) => import('./index').Pino;
  export default pino;
}
