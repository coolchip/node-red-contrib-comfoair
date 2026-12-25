'use strict';

const assert = require('assert').strict;
const EventEmitter = require('events');
const { afterEach, beforeEach, describe, it } = require('node:test');

// replace the library by a simulation, without a real port
class FakeComfoair extends EventEmitter {
    constructor(config) {
        super();
        if (!config.port) throw new TypeError('"path" is not defined');
        this.config = config;
        this.isClosed = false;
        FakeComfoair.instances.push(this);
    }

    runCommand(name, params, cb) {
        process.nextTick(cb, ...FakeComfoair.answer(name, params));
    }

    close(cb) {
        this.isClosed = true;
        process.nextTick(() => {
            this.emit('close');
            if (cb) cb();
        });
    }

    static getAvailableCommands() {
        return [{ name: 'getFanState' }, { name: 'setLevel' }];
    }

    static listPorts() {
        return FakeComfoair.ports;
    }
}
require.cache[require.resolve('comfoair')] = { exports: FakeComfoair };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('comfoair node', () => {
    let types;
    let routes;
    let configs;
    let log;
    let nodes;

    beforeEach(() => {
        FakeComfoair.instances = [];
        FakeComfoair.answer = () => [null, { type: 'ACK', valid: true }];
        types = {};
        routes = {};
        log = [];
        nodes = [];
        const RED = {
            nodes: {
                createNode(node) {
                    const emitter = new EventEmitter();
                    node.on = emitter.on.bind(emitter);
                    node.emit = emitter.emit.bind(emitter);
                    node.states = [];
                    node.warnings = [];
                    node.status = ({ fill }) => node.states.push(fill);
                    node.warn = (text) => node.warnings.push(text);
                    node.error = (text) => node.warnings.push(text);
                },
                getNode: (id) => configs[id],
                registerType: (name, type) => {
                    types[name] = type;
                }
            },
            log: {
                info: (text) => log.push(text),
                error: (text) => log.push(text)
            },
            _: (key) => key,
            auth: { needsPermission: () => undefined },
            httpAdmin: {
                get: (path, permission, handler) => {
                    routes[path] = handler;
                }
            }
        };
        require('../comfoair')(RED);
        require('../comfoair-connection')(RED);
        configs = {
            a: new types['comfoair-connection']({ serialport: '/dev/a', serialbaud: '9600', reconnectTimeout: '20' }),
            b: new types['comfoair-connection']({ serialport: '/dev/b' }),
            empty: new types['comfoair-connection']({})
        };
    });

    const create = (datasource) => {
        const node = new types.comfoair({ datasource });
        nodes.push(node);
        return node;
    };
    const close = (node) => {
        nodes = nodes.filter((item) => item !== node);
        return new Promise((resolve) => {
            if (!node.emit('close', resolve)) resolve();
        });
    };
    afterEach(() => Promise.all(nodes.map(close)));

    const input = (node, msg) => new Promise((resolve) => {
        let sent;
        node.emit('input', msg, (out) => {
            sent = out;
        }, (error) => resolve({ sent, error }));
    });

    it('uses the defaults for the connection', () => {
        assert.deepEqual([configs.b.serialbaud, configs.b.reconnectTimeout], [9600, 5000]);
    });

    it('sends the answer and keeps the other properties of the message', async () => {
        FakeComfoair.answer = (name, params) => [null, { type: 'RES', valid: true, payload: { name, params } }];
        const { sent, error } = await input(create('a'), { topic: 't', payload: { name: 'getFanState', params: {} } });
        assert.equal(error, undefined);
        assert.deepEqual(sent, { topic: 't', payload: { name: 'getFanState', params: {}, type: 'RES' } });
    });

    it('sends the acknowledge of a writing command', async () => {
        const { sent } = await input(create('a'), { payload: { name: 'setLevel', params: { level: 1 } } });
        assert.deepEqual(sent, { payload: { type: 'ACK' } });
    });

    it('reports errors of the library', async () => {
        FakeComfoair.answer = () => [new Error('unknown level: foo')];
        const { sent, error } = await input(create('a'), { payload: { name: 'setLevel', params: { level: 'foo' } } });
        assert.equal(sent, undefined);
        assert.equal(error, 'comfoair [/dev/a] runCommand(setLevel): unknown level: foo');
    });

    it('warns about invalid answers', async () => {
        FakeComfoair.answer = () => [null, { valid: false, error: 'Checksum is invalid' }];
        const node = create('a');
        assert.deepEqual(await input(node, { payload: { name: 'getFanState', params: {} } }), { sent: undefined, error: undefined });
        assert.deepEqual(node.warnings, ['Checksum is invalid for getFanState']);
    });

    it('rejects invalid messages', async () => {
        const node = create('a');
        for (const payload of [null, undefined, 1, 'x', {}, { name: 'getFanState' }, { name: 'close', params: {} }]) {
            assert.equal(typeof (await input(node, { payload })).error, 'string');
        }
        assert.deepEqual(await input(node, {}), { sent: undefined, error: undefined });
    });

    it('shows the status, also if the connection already exists', async () => {
        const first = create('a');
        FakeComfoair.instances[0].emit('open');
        assert.deepEqual(first.states, ['red', 'green']);
        assert.deepEqual(create('a').states, ['green']);
    });

    it('shares the connection and closes it with the last node', async () => {
        const [first, second] = [create('a'), create('a'), create('b')];
        assert.equal(FakeComfoair.instances.length, 2);
        await close(first);
        assert.equal(FakeComfoair.instances[0].isClosed, false);
        assert.ok((await input(second, { payload: { name: 'setLevel', params: {} } })).sent);
        await close(second);
        assert.equal(FakeComfoair.instances[0].isClosed, true);
        await sleep(40);
        assert.equal(FakeComfoair.instances.length, 2);
        assert.deepEqual(log, ['comfoair.errors.closed']);
    });

    it('reconnects once after an error and releases the port', async () => {
        const node = create('a');
        FakeComfoair.instances[0].emit('open');
        FakeComfoair.instances[0].emit('error', new Error('foo'));
        assert.match((await input(node, { payload: { name: 'setLevel', params: {} } })).error, /not connected/);
        await sleep(40);
        assert.equal(FakeComfoair.instances[0].isClosed, true);
        assert.equal(FakeComfoair.instances.length, 2);
        FakeComfoair.instances[1].emit('open');
        FakeComfoair.instances[1].emit('close');
        await sleep(40);
        assert.equal(FakeComfoair.instances.length, 3);
        FakeComfoair.instances[2].emit('open');
        assert.deepEqual(node.states, ['red', 'green', 'red', 'green', 'red', 'green']);
        assert.ok((await input(node, { payload: { name: 'setLevel', params: {} } })).sent);
    });

    it('does not reconnect after closing', async () => {
        const node = create('a');
        FakeComfoair.instances[0].emit('error', new Error('foo'));
        await close(node);
        await sleep(40);
        assert.equal(FakeComfoair.instances.length, 1);
    });

    it('survives a missing configuration', async () => {
        assert.deepEqual(create('unknown').warnings, ['comfoair.errors.missing-conf']);
        const { error } = await input(create('empty'), { payload: { name: 'setLevel', params: {} } });
        assert.match(error, /not connected/);
    });

    it('lists the serial ports', async () => {
        const request = () => new Promise((resolve) => {
            let status = 200;
            const res = {
                status(code) {
                    status = code;
                    return res;
                },
                json: (body) => resolve([status, body])
            };
            routes['/comfoair-serialports']({}, res);
        });
        FakeComfoair.ports = Promise.resolve([{ path: '/dev/a' }, { path: '/dev/b' }]);
        assert.deepEqual(await request(), [200, ['/dev/a', '/dev/b']]);
        FakeComfoair.ports = Promise.reject(new Error('foo'));
        assert.deepEqual(await request(), [500, { error: 'foo' }]);
    });
});
