'use strict';

const { listPorts } = require('comfoair');

module.exports = function (RED) {
    function ComfoairConnectionNode(config) {
        RED.nodes.createNode(this, config);
        this.serialport = config.serialport;
        this.serialbaud = parseInt(config.serialbaud) || 9600;
        this.reconnectTimeout = parseInt(config.reconnectTimeout) || 5000;
    }
    RED.nodes.registerType('comfoair-connection', ComfoairConnectionNode);

    RED.httpAdmin.get('/comfoair-serialports', RED.auth.needsPermission('serial.read'), (req, res) => {
        listPorts().then(
            (ports) => res.json(ports.map(({ path }) => path)),
            (err) => res.status(500).json({ error: err.message })
        );
    });
};
