// Μαζεύει τον ήχο της ηχογράφησης σε κομμάτια και τα στέλνει στη σελίδα.
class Collector extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("collector", Collector);
