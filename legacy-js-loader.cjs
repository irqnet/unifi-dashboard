/** Last webpack loader for browser code: lowers syntax (our own and that of all packages) to Chromium 53, the browser of webOS 4. */
const { transform } = require('esbuild');

module.exports = function legacyJsLoader(source) {
  const done = this.async();
  transform(source, { target: 'chrome53', loader: 'js', sourcefile: this.resourcePath }).then(
    (r) => done(null, r.code),
    (err) => done(err),
  );
};
