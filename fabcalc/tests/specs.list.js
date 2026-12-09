/* Add new spec files here — both the Node runner and tests/test.html read this list. */
var FC_SPECS = ['units.spec.js', 'catalog.spec.js', 'model.spec.js', 'cutopt.spec.js', 'pricing.spec.js', 'lighting.spec.js', 'templates.spec.js', 'geometry.spec.js', 'roofing.spec.js', 'playhouse.spec.js'];
var FC_CORE = ['units.js', 'catalog.js', 'model.js', 'cutopt.js', 'lighting.js', 'roofing.js', 'pricing.js', 'templates.js'];
if (typeof module !== 'undefined') module.exports = { FC_SPECS: FC_SPECS, FC_CORE: FC_CORE };
