const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// pdf-lib uses tslib. In the static export Metro picks tslib's Node wrapper,
// which has no default export there, so point it at the plain ES module.
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) =>
  name === 'tslib'
    ? { type: 'sourceFile', filePath: require.resolve('tslib/tslib.es6.js') }
    : (resolve ?? context.resolveRequest)(context, name, platform);

module.exports = config;
