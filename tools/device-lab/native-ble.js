'use strict';

// One private Hub, the shipping reconnect timer, Session, Link and macOS
// helper. Observe the boundaries without recording IDs, keys or packets.
const {startBluetooth} = require('../../host/bluetooth');
const {MacHelper} = require('../../host/mac-helper');

function bench(hub, Link, record, report, publish, helper = new MacHelper()) {
  const eligible = hub.wirelessPairings.bind(hub);
  let target, controller, attempt = 0;
  // An earlier Hub's unref'd retry timer must stay inert after a lab reset.
  hub.wirelessPairings = () => {
    if (!target) return new Map();
    const pairs = eligible();
    return pairs.size === 1 && pairs.has(target) ? pairs : new Map();
  };
  class TracedLink extends Link {
    constructor(kind, id, write, close, owner) {
      super(kind, id, line => {
        record('out', kind, line);
        const msg = JSON.parse(line);
        if (msg.t === 'hello') msg.host = 'Lab';
        write(JSON.stringify(msg) + '\n');
      }, close, owner);
    }
    feed(line) {
      record('in', this.kind, line.toString());
      super.feed(line);
    }
  }
  const observed = {
    available: helper.available,
    connect(id, receive) {
      if (!target || id !== target) throw new Error('Unexpected BLE target');
      const channel = ++attempt;
      const stream = helper.connect(id, event => {
        if (event.status) report({channel, state: event.status, closed: !!event.closed});
        if (event.data) report({channel, direction: 'in', bytes: Buffer.byteLength(event.data, 'base64')});
        receive(event);
        publish();
      });
      return {
        close: stream.close,
        write(bytes) {
          report({channel, direction: 'out', bytes: bytes.length});
          stream.write(bytes);
        },
      };
    },
  };
  return {
    start(id) {
      if (target && id === target) return;
      const pairs = eligible();
      if (target || !helper.available() || !hub.cfg.bluetooth.enabled || !pairs.has(id) ||
          pairs.size !== 1 || hub.connectedLinks().length) throw new Error('Not an isolated macOS BLE bench');
      target = id;
      report({controller: 'start'});
      // Subsequent connections must come from startBluetooth's own timer.
      if (!controller) controller = startBluetooth(hub, TracedLink, (_tag, _id, state) => {
        report({channel: attempt, session: state});
      }, observed);
      else controller.tick();
    },
    stop() {
      if (!target) return;
      target = undefined;
      controller?.tick();
      report({controller: 'stop'});
    },
    get active() { return !!target; },
  };
}

module.exports = {bench};
