export {
    CO_HTTP_CLIENT_TOKEN as CO_ANGULAR_HTTP_CLIENT_TOKEN,
    createAngularHttpClient,
    provideCoHttpClient,
    type AngularHttpProviderOptions,
    type AngularValueProvider,
} from "./angular.js";
export * from "./express.js";
export {
    CO_HTTP_CLIENT_TOKEN as CO_NEST_HTTP_CLIENT_TOKEN,
    CoHttpNestModule,
    createNestHttpMiddleware,
    createNestHttpProvider,
    type NestDynamicModuleLike,
    type NestHttpModuleOptions,
    type NestValueProvider,
} from "./nestjs.js";
export * from "./fastify.js";
export * from "./hono.js";
export * from "./koa.js";
