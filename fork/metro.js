'use strict';

const fs = require('fs');
const path = require('path');
const {buildOverlayFiles} = require('./brand/overlay');

const repoRoot = path.resolve(__dirname, '..');
const generatedDir = path.join(__dirname, 'generated');
const upstreamTransformer = require.resolve(
  'react-native-svg-transformer/react-native',
);

function writeOverlays() {
  const redirects = new Map();
  for (const [file, content] of buildOverlayFiles(repoRoot)) {
    const parts = file.split('/');
    const target = path.join(generatedDir, ...parts);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== content) {
      fs.writeFileSync(target, content);
    }
    redirects.set(path.join(repoRoot, ...parts), target);
  }
  return redirects;
}

module.exports = function withFork(config) {
  const transformer = config.transformer || {};
  if (transformer.babelTransformerPath !== upstreamTransformer) {
    throw new Error(
      `fork/metro.js expects upstream's babelTransformerPath to be ${upstreamTransformer}, found ${transformer.babelTransformerPath}. Update fork/metro-transformer.js for the new transformer first.`,
    );
  }
  const redirects = writeOverlays();
  const resolver = config.resolver || {};
  const upstreamResolve = resolver.resolveRequest;
  return {
    ...config,
    resolver: {
      ...resolver,
      resolveRequest(context, moduleName, platform) {
        const resolution = upstreamResolve
          ? upstreamResolve(context, moduleName, platform)
          : context.resolveRequest(context, moduleName, platform);
        if (resolution && resolution.type === 'sourceFile') {
          const target = redirects.get(path.normalize(resolution.filePath));
          if (target) {
            return {...resolution, filePath: target};
          }
        }
        return resolution;
      },
    },
    transformer: {
      ...transformer,
      babelTransformerPath: require.resolve('./metro-transformer'),
    },
  };
};
