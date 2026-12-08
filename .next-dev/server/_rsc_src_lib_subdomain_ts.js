"use strict";
/*
 * ATTENTION: An "eval-source-map" devtool has been used.
 * This devtool is neither made for production nor for readable output files.
 * It uses "eval()" calls to create a separate source file with attached SourceMaps in the browser devtools.
 * If you are trying to read the output file, select a different devtool (https://webpack.js.org/configuration/devtool/)
 * or disable the default devtool with "devtool: false".
 * If you are looking for production-ready output files, see mode: "production" (https://webpack.js.org/configuration/mode/).
 */
exports.id = "_rsc_src_lib_subdomain_ts";
exports.ids = ["_rsc_src_lib_subdomain_ts"];
exports.modules = {

/***/ "(rsc)/./src/lib/subdomain.ts":
/*!******************************!*\
  !*** ./src/lib/subdomain.ts ***!
  \******************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

eval("__webpack_require__.r(__webpack_exports__);\n/* harmony export */ __webpack_require__.d(__webpack_exports__, {\n/* harmony export */   isAdultSubdomainRequest: () => (/* binding */ isAdultSubdomainRequest)\n/* harmony export */ });\n/* harmony import */ var next_headers__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! next/headers */ \"(rsc)/./node_modules/next/dist/api/headers.js\");\n\n/**\n * Checks whether the current server-side request originates from the adult subdomain (adult.grouplinks.app).\n */ async function isAdultSubdomainRequest() {\n    try {\n        const h = await (0,next_headers__WEBPACK_IMPORTED_MODULE_0__.headers)();\n        const xAdult = h.get('x-adult-subdomain');\n        if (xAdult === 'true') return true;\n        const host = (h.get('x-forwarded-host') || h.get('host') || '').toLowerCase();\n        return host.startsWith('adult.') || host.includes('adult.grouplinks.app');\n    } catch  {\n        return false;\n    }\n}\n//# sourceURL=[module]\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiKHJzYykvLi9zcmMvbGliL3N1YmRvbWFpbi50cyIsIm1hcHBpbmdzIjoiOzs7OztBQUF1QztBQUV2Qzs7Q0FFQyxHQUNNLGVBQWVDO0lBQ3BCLElBQUk7UUFDRixNQUFNQyxJQUFJLE1BQU1GLHFEQUFPQTtRQUN2QixNQUFNRyxTQUFTRCxFQUFFRSxHQUFHLENBQUM7UUFDckIsSUFBSUQsV0FBVyxRQUFRLE9BQU87UUFDOUIsTUFBTUUsT0FBTyxDQUFDSCxFQUFFRSxHQUFHLENBQUMsdUJBQXVCRixFQUFFRSxHQUFHLENBQUMsV0FBVyxFQUFDLEVBQUdFLFdBQVc7UUFDM0UsT0FBT0QsS0FBS0UsVUFBVSxDQUFDLGFBQWFGLEtBQUtHLFFBQVEsQ0FBQztJQUNwRCxFQUFFLE9BQU07UUFDTixPQUFPO0lBQ1Q7QUFDRiIsInNvdXJjZXMiOlsiL2FwcC9hcHBsZXQvc3JjL2xpYi9zdWJkb21haW4udHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgaGVhZGVycyB9IGZyb20gJ25leHQvaGVhZGVycyc7XG5cbi8qKlxuICogQ2hlY2tzIHdoZXRoZXIgdGhlIGN1cnJlbnQgc2VydmVyLXNpZGUgcmVxdWVzdCBvcmlnaW5hdGVzIGZyb20gdGhlIGFkdWx0IHN1YmRvbWFpbiAoYWR1bHQuZ3JvdXBsaW5rcy5hcHApLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gaXNBZHVsdFN1YmRvbWFpblJlcXVlc3QoKTogUHJvbWlzZTxib29sZWFuPiB7XG4gIHRyeSB7XG4gICAgY29uc3QgaCA9IGF3YWl0IGhlYWRlcnMoKTtcbiAgICBjb25zdCB4QWR1bHQgPSBoLmdldCgneC1hZHVsdC1zdWJkb21haW4nKTtcbiAgICBpZiAoeEFkdWx0ID09PSAndHJ1ZScpIHJldHVybiB0cnVlO1xuICAgIGNvbnN0IGhvc3QgPSAoaC5nZXQoJ3gtZm9yd2FyZGVkLWhvc3QnKSB8fCBoLmdldCgnaG9zdCcpIHx8ICcnKS50b0xvd2VyQ2FzZSgpO1xuICAgIHJldHVybiBob3N0LnN0YXJ0c1dpdGgoJ2FkdWx0LicpIHx8IGhvc3QuaW5jbHVkZXMoJ2FkdWx0Lmdyb3VwbGlua3MuYXBwJyk7XG4gIH0gY2F0Y2gge1xuICAgIHJldHVybiBmYWxzZTtcbiAgfVxufVxuIl0sIm5hbWVzIjpbImhlYWRlcnMiLCJpc0FkdWx0U3ViZG9tYWluUmVxdWVzdCIsImgiLCJ4QWR1bHQiLCJnZXQiLCJob3N0IiwidG9Mb3dlckNhc2UiLCJzdGFydHNXaXRoIiwiaW5jbHVkZXMiXSwiaWdub3JlTGlzdCI6W10sInNvdXJjZVJvb3QiOiIifQ==\n//# sourceURL=webpack-internal:///(rsc)/./src/lib/subdomain.ts\n");

/***/ })

};
;