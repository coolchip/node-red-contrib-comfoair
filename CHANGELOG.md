# Changelog

## 1.1.0

- comfoair 2.1.0
  - new commands `getStatus`, `getDelays`, `getPreheaterState`, `getInputs`, `getSensorData`, `getHeaterSettings`, `getConnectorBoardVersion`, `setDelays`, `setHeaterSettings` and `setRs232Mode`
  - `getTemperatures`: `outgoing air` in `sensorConnected`, the misspelled `outgoning air` is still available
  - `getFlapState`: the motor currents have no unit

## 1.0.0

### Breaking changes

- Node.js 20 and Node-RED 3 or newer are required
- comfoair 2.0.0: invalid parameters are rejected and some values are corrected, see its [changelog](https://github.com/coolchip/node-comfoair/blob/master/CHANGELOG.md)
- **If you send `"39.00"` to `setComfortTemperature` to get 19 °C (as shown in the old example), send `19` now.**

### Fixed

- invalid parameters, e.g. an unknown level, crashed Node-RED
- deploying a single node closed the connection of all other nodes ("Connection closed. Please open Connection first.")
- the search button for serial ports did not work
- after an error the port was not released and several reconnects could run at the same time
- the status was missing for nodes using an already open connection
