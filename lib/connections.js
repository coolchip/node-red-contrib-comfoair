'use strict';

const EventEmitter = require('events');
const Comfoair = require('comfoair');

// Connection to a serial port, shared by all nodes using the same port.
// Emits 'connected' and 'disconnected' and reconnects by itself.
class Connection extends EventEmitter {
    constructor({ port, baud, reconnectTimeout }, log) {
        super();
        // one listener for each node
        this.setMaxListeners(0);
        this.port = port;
        this.baud = baud;
        this.reconnectTimeout = reconnectTimeout;
        this.log = log;
        this.users = 0;
        this.isConnected = false;
        this.connect();
    }

    connect() {
        let comfoair;
        try {
            comfoair = new Comfoair({ port: this.port, baud: this.baud });
        } catch (err) {
            // e.g. no port given
            this.log.error('error', { port: this.port, error: err.toString() });
            return;
        }
        this.comfoair = comfoair;

        comfoair.on('open', () => {
            if (this.comfoair !== comfoair) return;
            this.log.info('onopen', { port: this.port, baud: this.baud });
            this.isConnected = true;
            this.emit('connected');
        });
        // An error may be followed by a close event, but only the first one counts.
        const onLost = (key, err) => {
            if (this.comfoair !== comfoair) return;
            this.log.error(key, { port: this.port, error: String(err) });
            this.comfoair = null;
            this.isConnected = false;
            this.emit('disconnected');
            // release the port, otherwise it can't be opened again
            comfoair.close();
            this.timer = setTimeout(() => this.connect(), this.reconnectTimeout);
        };
        comfoair.on('error', (err) => onLost('error', err));
        comfoair.on('close', () => onLost('unexpected-close'));
    }

    runCommand(name, params, cb) {
        if (!this.comfoair) return cb(new Error('not connected'));
        this.comfoair.runCommand(name, params, cb);
    }

    close(cb) {
        clearTimeout(this.timer);
        const comfoair = this.comfoair;
        this.comfoair = null;
        this.isConnected = false;
        if (!comfoair) return cb();
        comfoair.close(() => {
            this.log.info('errors.closed', { port: this.port });
            cb();
        });
    }
}

// The connections by port. It is closed when the last node using it is gone.
class Connections {
    constructor(log) {
        this.log = log;
        this.connections = new Map();
    }

    acquire(config) {
        let connection = this.connections.get(config.port);
        if (!connection) {
            connection = new Connection(config, this.log);
            this.connections.set(config.port, connection);
        }
        connection.users++;
        return connection;
    }

    release(connection, cb) {
        connection.users--;
        if (connection.users > 0) return cb();
        this.connections.delete(connection.port);
        connection.close(cb);
    }
}

module.exports = Connections;
