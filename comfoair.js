'use strict';

const Comfoair = require('comfoair');
const Connections = require('./lib/connections');

const commandNames = Comfoair.getAvailableCommands().map(({ name }) => name);

module.exports = function (RED) {
    const connections = new Connections({
        info: (key, values) => RED.log.info(RED._(`comfoair.${key}`, values)),
        error: (key, values) => RED.log.error(RED._(`comfoair.errors.${key}`, values))
    });

    function ComfoairNode(config) {
        RED.nodes.createNode(this, config);
        const node = this;

        const serialConfig = RED.nodes.getNode(config.datasource);
        if (!serialConfig) {
            node.error(RED._('comfoair.errors.missing-conf'));
            return;
        }

        const connection = connections.acquire({
            port: serialConfig.serialport,
            baud: serialConfig.serialbaud,
            reconnectTimeout: serialConfig.reconnectTimeout
        });

        const showStatus = () => {
            node.status(connection.isConnected
                ? { fill: 'green', shape: 'dot', text: 'node-red:common.status.connected' }
                : { fill: 'red', shape: 'ring', text: 'node-red:common.status.not-connected' });
        };
        connection.on('connected', showStatus);
        connection.on('disconnected', showStatus);
        showStatus();

        node.on('input', (msg, send, done) => {
            if (!Object.hasOwn(msg, 'payload')) return done();

            const { name, params } = msg.payload ?? {};
            if (typeof name !== 'string') return done('Invalid data for msg.payload.name. Expected a function name as string.');
            if (typeof params !== 'object') return done('Invalid data for msg.payload.params. Expected an object.');
            if (!commandNames.includes(name)) return done(`Input '${name}' is no valid function name.`);

            connection.runCommand(name, params, (err, resp) => {
                if (err) return done(`comfoair [${connection.port}] runCommand(${name}): ${err.message}`);
                if (!resp.valid) {
                    node.warn(`${resp.error} for ${name}`);
                    return done();
                }
                msg.payload = { ...resp.payload, type: resp.type };
                send(msg);
                done();
            });
        });

        node.on('close', (done) => {
            connection.removeListener('connected', showStatus);
            connection.removeListener('disconnected', showStatus);
            connections.release(connection, done);
        });
    }

    RED.nodes.registerType('comfoair', ComfoairNode);
};
