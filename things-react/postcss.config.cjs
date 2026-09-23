// PostCSS pipeline mirroring the Ember app's `../ember-cli-build.js` (narwin-pack was import + nested
// there; here we use the equivalent standalone plugins), with the same `rem`/`em` unit helper functions.
function pixelsToUnit(pixels, unit, context = '16px') {
  return `${parseInt(pixels, 10) / parseInt(context, 10)}${unit}`;
}

const postcssUnitsFunctions = {
  em: (pixels, context) => pixelsToUnit(pixels, 'em', context),
  rem: (pixels, context) => pixelsToUnit(pixels, 'rem', context)
};

module.exports = {
  plugins: [
    require('postcss-import'),
    require('postcss-nested'),
    require('postcss-functions')({ functions: postcssUnitsFunctions })
  ]
};
