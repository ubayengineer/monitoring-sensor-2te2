const mqtt = require('mqtt');
const { getCanonicalRegion } = require('./lib/regions');

function parseSensorMessage(message) {
  const data = JSON.parse(message.toString());
  const sensorId = typeof data.sensor_id === 'string' ? data.sensor_id.trim() : '';
  const wilayah = typeof data.wilayah === 'string' ? data.wilayah.trim() : '';
  const rawValues = [data.suhu, data.kelembapan, data.asap, data.udara];
  const values = rawValues.map(Number);
  const hasValidReadings = rawValues.every((value) =>
    value !== null && value !== undefined && String(value).trim() !== ''
  ) && values.every(Number.isFinite);

  if (!sensorId || !getCanonicalRegion(wilayah) || !hasValidReadings) {
    throw new Error('Diperlukan sensor_id, wilayah Balikpapan yang valid, suhu, kelembapan, asap, dan udara.');
  }

  return {
    sensor_id: sensorId,
    wilayah,
    suhu: values[0],
    kelembapan: values[1],
    asap: values[2],
    udara: values[3]
  };
}

function startMqttWorker(db) {
  if (process.env.DISABLE_MQTT === 'true') {
    console.log('MQTT worker dinonaktifkan oleh DISABLE_MQTT=true');
    return null;
  }

  const brokerUrl = process.env.MQTT_BROKER || 'mqtt://broker.hivemq.com';
  const topicMqtt = process.env.MQTT_TOPIC || 'poltekba/2te2/sensor';
  const client = mqtt.connect(brokerUrl, {
    reconnectPeriod: 10000,
    connectTimeout: 10000
  });

  client.on('connect', () => {
    console.log(`Terhubung ke MQTT Broker (${brokerUrl})`);
    client.subscribe(topicMqtt, (err) => {
      if (err) console.error('Gagal subscribe topik MQTT:', err.message);
    });
  });

  client.on('error', (err) => {
    console.warn('Koneksi MQTT bermasalah:', err.message);
  });

  client.on('message', async (topic, message) => {
    let reading;
    try {
      reading = parseSensorMessage(message);
    } catch (error) {
      console.error('Payload MQTT sensor tidak valid:', error.message);
      return;
    }

    try {
      await db.insertSensorReading(reading);
      console.log(`Data sensor ${reading.sensor_id} (${reading.wilayah}) tersimpan`);
    } catch (error) {
      console.error(`Gagal menyimpan pembacaan sensor ${reading.sensor_id}:`, error.message);
    }
  });

  return client;
}

module.exports = { startMqttWorker, parseSensorMessage };
