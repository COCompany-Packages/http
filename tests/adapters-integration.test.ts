import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import "reflect-metadata";
import { afterAll, beforeAll, describe, it } from "vitest";
import express from "express";
import Fastify from "fastify";
import { Hono } from "hono";
import { serve as serveHono } from "@hono/node-server";
import Koa from "koa";
import { Controller, Get, Inject, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Injector } from "@angular/core";
import type { HttpClient } from "../dist/esm/client/index.js";
import {
    CO_HTTP_CLIENT_TOKEN as ANGULAR_HTTP_TOKEN,
    provideCoHttpClient,
} from "../dist/esm/adapters/angular.js";
import { createExpressHttpMiddleware } from "../dist/esm/adapters/express.js";
import { registerFastifyHttp } from "../dist/esm/adapters/fastify.js";
import { createHonoHttpMiddleware } from "../dist/esm/adapters/hono.js";
import { createKoaHttpMiddleware } from "../dist/esm/adapters/koa.js";
import {
    CO_HTTP_CLIENT_TOKEN as NEST_HTTP_TOKEN,
    CoHttpNestModule,
} from "../dist/esm/adapters/nestjs.js";

describe("@co-company/http — End-to-End Integration with Angular >= 22, Express, NestJS, Fastify, Hono & Koa", () => {
    let upstream: Server;
    let upstreamUrl: string;

    beforeAll(async () => {
        upstream = createServer((req, res) => {
            const corr = req.headers["x-correlation-id"] ?? "";
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
                JSON.stringify({
                    upstreamPath: req.url,
                    echoedCorrelationId: corr,
                }),
            );
        });
        await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
        const addr = upstream.address() as AddressInfo;
        upstreamUrl = `http://127.0.0.1:${addr.port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => upstream.close(() => resolve()));
    });

    it("integrates end-to-end with Express 5", async () => {
        const app = express();
        app.use(createExpressHttpMiddleware({ baseUrl: upstreamUrl }));
        app.get("/proxy", async (req, res) => {
            const http = (req as unknown as { http: HttpClient }).http;
            const data = await http.get<{ upstreamPath: string; echoedCorrelationId: string }>(
                "/from-express",
            );
            res.json(data);
        });

        const server = await new Promise<Server>((resolve) => {
            const s = app.listen(0, "127.0.0.1", () => resolve(s));
        });
        try {
            const port = (server.address() as AddressInfo).port;
            const res = await fetch(`http://127.0.0.1:${port}/proxy`, {
                headers: { "X-Correlation-Id": "corr-express-1" },
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("x-correlation-id"), "corr-express-1");
            assert.deepEqual(await res.json(), {
                upstreamPath: "/from-express",
                echoedCorrelationId: "corr-express-1",
            });
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it("integrates end-to-end with Fastify 5", async () => {
        const app = Fastify({ logger: false });
        registerFastifyHttp(app as never, { baseUrl: upstreamUrl });
        app.get("/proxy", async (req) => {
            const http = (req as unknown as { http: HttpClient }).http;
            return http.get("/from-fastify");
        });

        await app.listen({ port: 0, host: "127.0.0.1" });
        try {
            const addr = app.server.address() as AddressInfo;
            const res = await fetch(`http://127.0.0.1:${addr.port}/proxy`, {
                headers: { "X-Correlation-Id": "corr-fastify-1" },
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("x-correlation-id"), "corr-fastify-1");
            assert.deepEqual(await res.json(), {
                upstreamPath: "/from-fastify",
                echoedCorrelationId: "corr-fastify-1",
            });
        } finally {
            await app.close();
        }
    });

    it("integrates end-to-end with Hono 5", async () => {
        const app = new Hono<{ Variables: { http: HttpClient } }>();
        app.use("*", createHonoHttpMiddleware({ baseUrl: upstreamUrl }) as never);
        app.get("/proxy", async (c) => {
            const data = await c.get("http").get("/from-hono");
            return c.json(data);
        });

        const server = serveHono({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
        await new Promise<void>((resolve) => {
            if (server.listening) resolve();
            else server.once("listening", () => resolve());
        });
        try {
            const addr = server.address() as AddressInfo;
            const res = await fetch(`http://127.0.0.1:${addr.port}/proxy`, {
                headers: { "X-Correlation-Id": "corr-hono-1" },
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("x-correlation-id"), "corr-hono-1");
            assert.deepEqual(await res.json(), {
                upstreamPath: "/from-hono",
                echoedCorrelationId: "corr-hono-1",
            });
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it("integrates end-to-end with Koa 3", async () => {
        const app = new Koa();
        app.use(createKoaHttpMiddleware({ baseUrl: upstreamUrl }) as never);
        app.use(async (ctx) => {
            const http = ctx.state.http as HttpClient;
            ctx.body = await http.get("/from-koa");
        });

        const server = await new Promise<Server>((resolve) => {
            const s = app.listen(0, "127.0.0.1", () => resolve(s));
        });
        try {
            const port = (server.address() as AddressInfo).port;
            const res = await fetch(`http://127.0.0.1:${port}/proxy`, {
                headers: { "X-Correlation-Id": "corr-koa-1" },
            });
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("x-correlation-id"), "corr-koa-1");
            assert.deepEqual(await res.json(), {
                upstreamPath: "/from-koa",
                echoedCorrelationId: "corr-koa-1",
            });
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it("integrates end-to-end with NestJS 12", async () => {
        class ProxyController {
            readonly http: HttpClient;
            constructor(http: HttpClient) {
                this.http = http;
            }
            async handle() {
                return this.http.get("/from-nestjs", { correlationId: "corr-nest-1" });
            }
        }
        Controller("proxy")(ProxyController);
        Inject(NEST_HTTP_TOKEN)(ProxyController, undefined, 0);
        const desc = Object.getOwnPropertyDescriptor(ProxyController.prototype, "handle")!;
        Get()(ProxyController.prototype, "handle", desc);
        Object.defineProperty(ProxyController.prototype, "handle", desc);

        class AppModule {}
        Module({
            imports: [CoHttpNestModule.forRoot({ baseUrl: upstreamUrl }) as never],
            controllers: [ProxyController],
        })(AppModule);

        const app = await NestFactory.create(AppModule, { logger: false });
        await app.listen(0, "127.0.0.1");
        try {
            const url = await app.getUrl();
            const res = await fetch(`${url}/proxy`);
            assert.equal(res.status, 200);
            assert.deepEqual(await res.json(), {
                upstreamPath: "/from-nestjs",
                echoedCorrelationId: "corr-nest-1",
            });
        } finally {
            await app.close();
        }
    });

    it("integrates end-to-end with Angular >= 22 DI Injector", async () => {
        const injector = Injector.create({
            providers: [...provideCoHttpClient({ baseUrl: upstreamUrl })] as never,
        });
        const client = injector.get(ANGULAR_HTTP_TOKEN as never) as HttpClient;
        const data = await client.get<{ upstreamPath: string; echoedCorrelationId: string }>(
            "/from-angular",
            { correlationId: "corr-angular-22" },
        );
        assert.deepEqual(data, {
            upstreamPath: "/from-angular",
            echoedCorrelationId: "corr-angular-22",
        });
    });
});
