const mqtt = require('mqtt');
const { REGION_SET } = require('./lib/regions');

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
    try {
      const data = JSON.parse(message.toString());
      const sensorId = typeof data.sensor_id === 'string' ? data.sensor_id.trim() : '';
      const rawValues = [data.suhu, data.asap, data.udara];
      const values = rawValues.map(Number);
      const hasValidReadings = rawValues.every((value) =>
        value !== null && value !== undefined && String(value).trim() !== ''
      ) && values.every(Number.isFinite);

      if (sensorId && REGION_SET.has(data.wilayah) && hasValidReadings) {
        await db.insertSensorReading({
          sensor_id: sensorId,
          wilayah: data.wilayah,
          suhu: values[0],
          asap: values[1],
          udara: values[2]
        });
        console.log(`Data sensor ${sensorId} (${data.wilayah}) tersimpan!`);
      } else {
        console.error(
          'Format data sensor salah; diperlukan sensor_id, wilayah yang valid, suhu, asap, dan udara:',
          message.toString()
        );
      }
    } catch (error) {
      console.error('Format pesan MQTT salah (harus JSON):', message.toString());
    }
  });

  return client;
}

module.exports = { startMqttWorker };
