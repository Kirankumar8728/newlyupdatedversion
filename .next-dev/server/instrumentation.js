"use strict";
/*
 * ATTENTION: An "eval-source-map" devtool has been used.
 * This devtool is neither made for production nor for readable output files.
 * It uses "eval()" calls to create a separate source file with attached SourceMaps in the browser devtools.
 * If you are trying to read the output file, select a different devtool (https://webpack.js.org/configuration/devtool/)
 * or disable the default devtool with "devtool: false".
 * If you are looking for production-ready output files, see mode: "production" (https://webpack.js.org/configuration/mode/).
 */
(() => {
var exports = {};
exports.id = "instrumentation";
exports.ids = ["instrumentation"];
exports.modules = {

/***/ "(instrument)/./src/instrumentation.ts":
/*!********************************!*\
  !*** ./src/instrumentation.ts ***!
  \********************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

eval("__webpack_require__.r(__webpack_exports__);\n/* harmony export */ __webpack_require__.d(__webpack_exports__, {\n/* harmony export */   register: () => (/* binding */ register)\n/* harmony export */ });\nasync function register() {\n    if (true) {\n        // Gracefully handle redundant server close events during Hostinger process restarts (SIGTERM/SIGINT)\n        process.on('uncaughtException', (err)=>{\n            if (err?.code === 'ERR_SERVER_NOT_RUNNING' || err?.message?.includes('Server is not running')) {\n                return;\n            }\n            console.error('[Server Uncaught Exception]:', err);\n        });\n        const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build' || Array.isArray(process.argv) && process.argv.some((arg)=>arg && arg.includes('build')) || process.env.npm_lifecycle_event === 'build';\n        const isDev = \"development\" === 'development';\n        if (!isBuildPhase && !isDev) {\n            try {\n                const { startKeepAlive } = await __webpack_require__.e(/*! import() */ \"_instrument_src_lib_keepalive_ts\").then(__webpack_require__.bind(__webpack_require__, /*! @/src/lib/keepalive */ \"(instrument)/./src/lib/keepalive.ts\"));\n                startKeepAlive();\n            } catch (err) {\n            // Ignore initialization errors during build/shutdown\n            }\n        }\n    }\n}\n//# sourceURL=[module]\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiKGluc3RydW1lbnQpLy4vc3JjL2luc3RydW1lbnRhdGlvbi50cyIsIm1hcHBpbmdzIjoiOzs7O0FBQU8sZUFBZUE7SUFDcEIsSUFBSUMsSUFBcUMsRUFBRTtRQUN6QyxxR0FBcUc7UUFDckdBLFFBQVFHLEVBQUUsQ0FBQyxxQkFBcUIsQ0FBQ0M7WUFDL0IsSUFBSUEsS0FBS0MsU0FBUyw0QkFBNEJELEtBQUtFLFNBQVNDLFNBQVMsMEJBQTBCO2dCQUM3RjtZQUNGO1lBQ0FDLFFBQVFDLEtBQUssQ0FBQyxnQ0FBZ0NMO1FBQ2hEO1FBRUEsTUFBTU0sZUFDSlYsUUFBUUMsR0FBRyxDQUFDVSxVQUFVLEtBQUssNEJBQzFCQyxNQUFNQyxPQUFPLENBQUNiLFFBQVFjLElBQUksS0FBS2QsUUFBUWMsSUFBSSxDQUFDQyxJQUFJLENBQUNDLENBQUFBLE1BQU9BLE9BQU9BLElBQUlULFFBQVEsQ0FBQyxhQUM3RVAsUUFBUUMsR0FBRyxDQUFDZ0IsbUJBQW1CLEtBQUs7UUFFdEMsTUFBTUMsUUFBUWxCLGtCQUF5QjtRQUV2QyxJQUFJLENBQUNVLGdCQUFnQixDQUFDUSxPQUFPO1lBQzNCLElBQUk7Z0JBQ0YsTUFBTSxFQUFFQyxjQUFjLEVBQUUsR0FBRyxNQUFNLCtMQUE2QjtnQkFDOURBO1lBQ0YsRUFBRSxPQUFPZixLQUFLO1lBQ1oscURBQXFEO1lBQ3ZEO1FBQ0Y7SUFDRjtBQUNGIiwic291cmNlcyI6WyIvYXBwL2FwcGxldC9zcmMvaW5zdHJ1bWVudGF0aW9uLnRzIl0sInNvdXJjZXNDb250ZW50IjpbImV4cG9ydCBhc3luYyBmdW5jdGlvbiByZWdpc3RlcigpIHtcbiAgaWYgKHByb2Nlc3MuZW52Lk5FWFRfUlVOVElNRSA9PT0gJ25vZGVqcycpIHtcbiAgICAvLyBHcmFjZWZ1bGx5IGhhbmRsZSByZWR1bmRhbnQgc2VydmVyIGNsb3NlIGV2ZW50cyBkdXJpbmcgSG9zdGluZ2VyIHByb2Nlc3MgcmVzdGFydHMgKFNJR1RFUk0vU0lHSU5UKVxuICAgIHByb2Nlc3Mub24oJ3VuY2F1Z2h0RXhjZXB0aW9uJywgKGVycjogYW55KSA9PiB7XG4gICAgICBpZiAoZXJyPy5jb2RlID09PSAnRVJSX1NFUlZFUl9OT1RfUlVOTklORycgfHwgZXJyPy5tZXNzYWdlPy5pbmNsdWRlcygnU2VydmVyIGlzIG5vdCBydW5uaW5nJykpIHtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgY29uc29sZS5lcnJvcignW1NlcnZlciBVbmNhdWdodCBFeGNlcHRpb25dOicsIGVycik7XG4gICAgfSk7XG5cbiAgICBjb25zdCBpc0J1aWxkUGhhc2UgPVxuICAgICAgcHJvY2Vzcy5lbnYuTkVYVF9QSEFTRSA9PT0gJ3BoYXNlLXByb2R1Y3Rpb24tYnVpbGQnIHx8XG4gICAgICAoQXJyYXkuaXNBcnJheShwcm9jZXNzLmFyZ3YpICYmIHByb2Nlc3MuYXJndi5zb21lKGFyZyA9PiBhcmcgJiYgYXJnLmluY2x1ZGVzKCdidWlsZCcpKSkgfHxcbiAgICAgIHByb2Nlc3MuZW52Lm5wbV9saWZlY3ljbGVfZXZlbnQgPT09ICdidWlsZCc7XG5cbiAgICBjb25zdCBpc0RldiA9IHByb2Nlc3MuZW52Lk5PREVfRU5WID09PSAnZGV2ZWxvcG1lbnQnO1xuXG4gICAgaWYgKCFpc0J1aWxkUGhhc2UgJiYgIWlzRGV2KSB7XG4gICAgICB0cnkge1xuICAgICAgICBjb25zdCB7IHN0YXJ0S2VlcEFsaXZlIH0gPSBhd2FpdCBpbXBvcnQoJ0Avc3JjL2xpYi9rZWVwYWxpdmUnKTtcbiAgICAgICAgc3RhcnRLZWVwQWxpdmUoKTtcbiAgICAgIH0gY2F0Y2ggKGVycikge1xuICAgICAgICAvLyBJZ25vcmUgaW5pdGlhbGl6YXRpb24gZXJyb3JzIGR1cmluZyBidWlsZC9zaHV0ZG93blxuICAgICAgfVxuICAgIH1cbiAgfVxufVxuIl0sIm5hbWVzIjpbInJlZ2lzdGVyIiwicHJvY2VzcyIsImVudiIsIk5FWFRfUlVOVElNRSIsIm9uIiwiZXJyIiwiY29kZSIsIm1lc3NhZ2UiLCJpbmNsdWRlcyIsImNvbnNvbGUiLCJlcnJvciIsImlzQnVpbGRQaGFzZSIsIk5FWFRfUEhBU0UiLCJBcnJheSIsImlzQXJyYXkiLCJhcmd2Iiwic29tZSIsImFyZyIsIm5wbV9saWZlY3ljbGVfZXZlbnQiLCJpc0RldiIsInN0YXJ0S2VlcEFsaXZlIl0sImlnbm9yZUxpc3QiOltdLCJzb3VyY2VSb290IjoiIn0=\n//# sourceURL=webpack-internal:///(instrument)/./src/instrumentation.ts\n");

/***/ }),

/***/ "../app-render/action-async-storage.external":
/*!*******************************************************************************!*\
  !*** external "next/dist/server/app-render/action-async-storage.external.js" ***!
  \*******************************************************************************/
/***/ ((module) => {

module.exports = require("next/dist/server/app-render/action-async-storage.external.js");

/***/ }),

/***/ "../app-render/after-task-async-storage.external":
/*!***********************************************************************************!*\
  !*** external "next/dist/server/app-render/after-task-async-storage.external.js" ***!
  \***********************************************************************************/
/***/ ((module) => {

module.exports = require("next/dist/server/app-render/after-task-async-storage.external.js");

/***/ }),

/***/ "../app-render/work-async-storage.external":
/*!*****************************************************************************!*\
  !*** external "next/dist/server/app-render/work-async-storage.external.js" ***!
  \*****************************************************************************/
/***/ ((module) => {

module.exports = require("next/dist/server/app-render/work-async-storage.external.js");

/***/ }),

/***/ "../app-render/work-unit-async-storage.external":
/*!**********************************************************************************!*\
  !*** external "next/dist/server/app-render/work-unit-async-storage.external.js" ***!
  \**********************************************************************************/
/***/ ((module) => {

module.exports = require("next/dist/server/app-render/work-unit-async-storage.external.js");

/***/ }),

/***/ "@aws-sdk/client-s3":
/*!*************************************!*\
  !*** external "@aws-sdk/client-s3" ***!
  \*************************************/
/***/ ((module) => {

module.exports = require("@aws-sdk/client-s3");

/***/ }),

/***/ "@google/genai":
/*!********************************!*\
  !*** external "@google/genai" ***!
  \********************************/
/***/ ((module) => {

module.exports = import("@google/genai");;

/***/ }),

/***/ "crypto":
/*!*************************!*\
  !*** external "crypto" ***!
  \*************************/
/***/ ((module) => {

module.exports = require("crypto");

/***/ }),

/***/ "fs":
/*!*********************!*\
  !*** external "fs" ***!
  \*********************/
/***/ ((module) => {

module.exports = require("fs");

/***/ }),

/***/ "mysql2/promise":
/*!*********************************!*\
  !*** external "mysql2/promise" ***!
  \*********************************/
/***/ ((module) => {

module.exports = require("mysql2/promise");

/***/ }),

/***/ "next/dist/compiled/next-server/app-page.runtime.dev.js":
/*!*************************************************************************!*\
  !*** external "next/dist/compiled/next-server/app-page.runtime.dev.js" ***!
  \*************************************************************************/
/***/ ((module) => {

module.exports = require("next/dist/compiled/next-server/app-page.runtime.dev.js");

/***/ }),

/***/ "node-html-parser":
/*!***********************************!*\
  !*** external "node-html-parser" ***!
  \***********************************/
/***/ ((module) => {

module.exports = import("node-html-parser");;

/***/ }),

/***/ "os":
/*!*********************!*\
  !*** external "os" ***!
  \*********************/
/***/ ((module) => {

module.exports = require("os");

/***/ }),

/***/ "path":
/*!***********************!*\
  !*** external "path" ***!
  \***********************/
/***/ ((module) => {

module.exports = require("path");

/***/ }),

/***/ "sharp":
/*!************************!*\
  !*** external "sharp" ***!
  \************************/
/***/ ((module) => {

module.exports = import("sharp");;

/***/ })

};
;

// load runtime
var __webpack_require__ = require("./webpack-runtime.js");
__webpack_require__.C(exports);
var __webpack_exec__ = (moduleId) => (__webpack_require__(__webpack_require__.s = moduleId))
var __webpack_exports__ = (__webpack_exec__("(instrument)/./src/instrumentation.ts"));
module.exports = __webpack_exports__;

})();