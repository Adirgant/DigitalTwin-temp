const brokerUrl = 'ws://broker.emqx.io:8083/mqtt';
const clientId = 'kimbal-web-' + Math.random().toString(16).slice(2, 10);

const topics = {
    display: '9812/setDisplay',
    backlight: '9812/setBacklight',
    buttonStatus: '9812/buttonStatus',
    // magnetDetection: '9812/magnetDetection',
    coverDetection: '9812/coverDetection',
    powerGenerator: '9812/powerGenerator',
    rtc: '9812/getRtc'
};

const ACTIVE_LED_CONSTANT = 3200;
const REACTIVE_LED_CONSTANT = 3200;
const ENERGY_TICK_MS = 100;

const mainDigits = [
    document.getElementById('md0'),
    document.getElementById('md1'),
    document.getElementById('md2'),
    document.getElementById('md3'),
    document.getElementById('md4'),
    document.getElementById('md5'),
    document.getElementById('md6')
];

const mainSeparators = [
    document.getElementById('sep0'),
    document.getElementById('sep1'),
    document.getElementById('sep2'),
    document.getElementById('sep3'),
    document.getElementById('sep4'),
    document.getElementById('sep5')
];

const numDisplayEl = document.getElementById('numDisplay');
const meterButtonEl = document.getElementById('meterButton');
const lcdBgEl = document.getElementById('lcdBg');
const onlineIndicatorEl = document.getElementById('onlineIndicator');
const refreshBtnEl = document.getElementById('refreshBtn');

// const simMagnetEl = document.getElementById('simMagnet');
const simTerminalCoverEl = document.getElementById('simTerminalCover');
const simMeterCoverEl = document.getElementById('simMeterCover');
const simNicCoverEl = document.getElementById('simNicCover');

const inputVoltageEl = document.getElementById('inputVoltage');
const inputPhaseCurrentEl = document.getElementById('inputPhaseCurrent');
const inputNeutralCurrentEl = document.getElementById('inputNeutralCurrent');
const inputPowerFactorEl = document.getElementById('inputPowerFactor');
const inputFrequencyEl = document.getElementById('inputFrequency');

const ledActiveEl = document.getElementById('ledActive');
const ledReactiveEl = document.getElementById('ledReactive');

const rtcValueEl = document.getElementById('rtcDisplay');

const iconEls = {};
document.querySelectorAll('.icon-item[data-icon]').forEach((el) => {
    iconEls[el.dataset.icon] = el;
});

let activeEnergyWhAcc = 0;
let reactiveEnergyVArhAcc = 0;
let powerPublishDebounceTimer = null;

function setMqttStatus(connected) {
    if (connected) {
        onlineIndicatorEl.textContent = '● Frontend UI ONLINE';
        onlineIndicatorEl.style.color = '#6ee7b7';
    } else {
        onlineIndicatorEl.textContent = '● Frontend UI OFFLINE';
        onlineIndicatorEl.style.color = '#fca5a5';
    }
}

function handleMainDisplay(msg) {
    const clean = String(msg)
        .replace(/[.:]/g, '')
        .padEnd(7, ' ')
        .slice(0, 7);

    for (let i = 0; i < 7; i++) {
        mainDigits[i].textContent = clean[i];
    }
}

function handleNumDisplay(msg) {
    numDisplayEl.textContent = String(msg)
        .padEnd(2, ' ')
        .slice(0, 2);
}

function setIconState(iconName, isOn) {
    const el = iconEls[iconName];
    if (!el) return;

    el.classList.toggle('active', isOn);
    el.classList.toggle('inactive', !isOn);
}

function parseBitmask(msg) {
    const raw = String(msg).trim();

    try {
        if (raw.startsWith('0x') || raw.startsWith('0X')) return BigInt(raw);
        if (raw.startsWith('0b') || raw.startsWith('0B')) return BigInt(raw);
        return BigInt(raw);
    } catch (e) {
        console.error('Invalid icon bitmask:', msg);
        return 0n;
    }
}

function isBitSet(mask, bit) {
    return (mask & (1n << BigInt(bit))) !== 0n;
}

function setMainSeparator(index, isOn) {
    const el = mainSeparators[index];
    if (!el) return;

    el.classList.toggle('on', isOn);
    el.classList.toggle('off', !isOn);
}

function clearMainSeparators() {
    for (let i = 0; i < mainSeparators.length; i++) {
        setMainSeparator(i, false);
    }
}

function handleIcons(msg) {
    const mask = parseBitmask(msg);

    setIconState('h', isBitSet(mask, 0));
    setIconState('r', isBitSet(mask, 1));
    setIconState('a', isBitSet(mask, 2));
    setIconState('forward', isBitSet(mask, 3));
    setIconState('slash', isBitSet(mask, 4));
    setIconState('v', isBitSet(mask, 5));
    setIconState('k', isBitSet(mask, 6));
    setIconState('network', isBitSet(mask, 7));
    setIconState('earth', isBitSet(mask, 9));
    setIconState('net', isBitSet(mask, 14));
    setIconState('export', isBitSet(mask, 15));
    setIconState('magnetic', isBitSet(mask, 16));
    setIconState('battery', isBitSet(mask, 17));
    setIconState('disconnect', isBitSet(mask, 18));
    setIconState('c', isBitSet(mask, 19));
    setIconState('neutral-disturbance', isBitSet(mask, 20));
    setIconState('month-date', isBitSet(mask, 21));
    setIconState('bill', isBitSet(mask, 22));
    setIconState('rupee', isBitSet(mask, 23));
    setIconState('tamper', isBitSet(mask, 24));

    setMainSeparator(0, isBitSet(mask, 13));
    setMainSeparator(1, isBitSet(mask, 11));
    setMainSeparator(2, isBitSet(mask, 12));
    setMainSeparator(3, isBitSet(mask, 10));
    setMainSeparator(4, isBitSet(mask, 12));
    setMainSeparator(5, isBitSet(mask, 8));
}

function handleBacklight(msg) {
    const value = String(msg).trim().toUpperCase();
    const isOn = value === '1' || value === 'ON' || value === 'TRUE';

    lcdBgEl.classList.toggle('backlight-on', isOn);
    lcdBgEl.classList.toggle('backlight-off', !isOn);
}

function handleDisplayPayload(msg) {
    try {
        const data = JSON.parse(msg);

        const mainText = data.main ?? '0000000';
        const secondaryText = data.secondary ?? '00';
        const iconsValue = data.icons ?? '0';

        handleMainDisplay(mainText);
        handleNumDisplay(secondaryText);
        handleIcons(String(iconsValue));
    } catch (e) {
        console.error('Invalid display JSON:', msg, e);
    }
}

const client = mqtt.connect(brokerUrl, {
    clientId,
    clean: true,
    connectTimeout: 4000,
    reconnectPeriod: 1000
});

client.on('connect', () => {
    setMqttStatus(true);

    client.subscribe([topics.display, topics.backlight, topics.rtc], (err) => {
        if (err) {
            console.error('Subscribe error:', err);
            setMqttStatus(false);
        } else {
            console.log('Subscribed to topics');
            publishPowerGeneratorState();
        }
    });
});

client.on('reconnect', () => setMqttStatus(false));
client.on('close', () => setMqttStatus(false));
client.on('offline', () => setMqttStatus(false));

client.on('error', (err) => {
    console.error('MQTT error:', err);
    setMqttStatus(false);
});

client.on('message', (topic, payload) => {
    const msg = payload.toString();
    console.log('Message:', topic, msg);

    if (topic === topics.display) {
        handleDisplayPayload(msg);
    } else if (topic === topics.backlight) {
        handleBacklight(msg);
    }else if (topic === topics.rtc) {
        if (rtcValueEl) {
            rtcValueEl.textContent = msg || '—';   // show exactly what was received
        }
    }
});

function publishIfConnected(topic, value, qos = 0, retain = false) {
    if (!client.connected) {
        console.warn('MQTT not connected, skip publish:', topic, value);
        return;
    }

    client.publish(topic, String(value), { qos, retain }, (err) => {
        if (err) {
            console.error('Publish failed:', topic, value, err);
        } else {
            console.log(`Published with QoS ${qos}, retain=${retain}:`, topic, value);
        }
    });
}

let isButtonPressed = false;

function pressButton() {
    if (isButtonPressed) return;
    isButtonPressed = true;
    meterButtonEl.classList.add('pressed');
    publishIfConnected(topics.buttonStatus, 'PRESS', 0);
}

function releaseButton() {
    if (!isButtonPressed) return;
    isButtonPressed = false;
    meterButtonEl.classList.remove('pressed');
    publishIfConnected(topics.buttonStatus, 'RELEASE', 0);
}

meterButtonEl.addEventListener('mousedown', (e) => {
    e.preventDefault();
    pressButton();
});

window.addEventListener('mouseup', () => {
    releaseButton();
});

meterButtonEl.addEventListener('mouseleave', () => {
    if (isButtonPressed) releaseButton();
});

meterButtonEl.addEventListener('touchstart', (e) => {
    e.preventDefault();
    pressButton();
}, { passive: false });

meterButtonEl.addEventListener('touchend', (e) => {
    e.preventDefault();
    releaseButton();
}, { passive: false });

meterButtonEl.addEventListener('touchcancel', (e) => {
    e.preventDefault();
    releaseButton();
}, { passive: false });

// function publishMagnetState() {
//     const value = simMagnetEl.checked ? 1 : 0;
//     publishIfConnected(topics.magnetDetection, value, 1, true);
// }

function publishCoverState() {
    const payload = {
        terminal_cover: simTerminalCoverEl.checked ? 1 : 0,
        meter_cover: simMeterCoverEl.checked ? 1 : 0,
        nic_cover: simNicCoverEl.checked ? 1 : 0
    };

    publishIfConnected(topics.coverDetection, JSON.stringify(payload), 1, true);
}

// simMagnetEl.addEventListener('change', publishMagnetState);
simTerminalCoverEl.addEventListener('change', publishCoverState);
simMeterCoverEl.addEventListener('change', publishCoverState);
simNicCoverEl.addEventListener('change', publishCoverState);

refreshBtnEl.addEventListener('click', () => {
    setMqttStatus(client.connected);
    publishPowerGeneratorState();
});

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function pulseLedOnce(el, onTimeMs = 85) {
    if (!el) return;
    el.classList.add('pulse-on');
    setTimeout(() => {
        el.classList.remove('pulse-on');
    }, onTimeMs);
}

function getMeterValues() {
    const voltage = Number(inputVoltageEl.value) || 0;
    const phaseCurrent = Number(inputPhaseCurrentEl.value) || 0;
    const neutralCurrent = Number(inputNeutralCurrentEl.value) || 0;
    const powerFactor = clamp(Number(inputPowerFactorEl.value) || 0, -1, 1);
    const frequency = Number(inputFrequencyEl.value) || 0;

    return {
        voltage,
        phaseCurrent,
        neutralCurrent,
        powerFactor,
        frequency
    };
}

function calculatePowers() {
    const { voltage, phaseCurrent, powerFactor } = getMeterValues();

    const apparentPowerVA = Math.max(0, voltage * phaseCurrent);
    const activePowerW = voltage * phaseCurrent * powerFactor;
    const reactivePowerVAR = Math.sqrt(
        Math.max(0, (apparentPowerVA * apparentPowerVA) - (activePowerW * activePowerW))
    );

    return {
        activePowerW,
        reactivePowerVAR
    };
}

function resetEnergyAccumulators() {
    activeEnergyWhAcc = 0;
    reactiveEnergyVArhAcc = 0;
}

function meterEnergyTick() {
    const { activePowerW, reactivePowerVAR } = calculatePowers();

    const dtSeconds = ENERGY_TICK_MS / 1000;
    const activeEnergyPerPulseWh = 1000 / ACTIVE_LED_CONSTANT;
    const reactiveEnergyPerPulseVArh = 1000 / REACTIVE_LED_CONSTANT;

    const activePowerMagnitudeW = Math.abs(activePowerW);
    const reactivePowerMagnitudeVAR = Math.abs(reactivePowerVAR);

    activeEnergyWhAcc += (activePowerMagnitudeW * dtSeconds) / 3600;
    reactiveEnergyVArhAcc += (reactivePowerMagnitudeVAR * dtSeconds) / 3600;

    while (activeEnergyWhAcc >= activeEnergyPerPulseWh) {
        activeEnergyWhAcc -= activeEnergyPerPulseWh;
        pulseLedOnce(ledActiveEl);
    }

    while (reactiveEnergyVArhAcc >= reactiveEnergyPerPulseVArh) {
        reactiveEnergyVArhAcc -= reactiveEnergyPerPulseVArh;
        pulseLedOnce(ledReactiveEl);
    }
}

function publishPowerGeneratorState() {
    const values = getMeterValues();

    const payload = {
        voltage: values.voltage,
        phase_current: values.phaseCurrent,
        neutral_current: values.neutralCurrent,
        power_factor: values.powerFactor,
        frequency: values.frequency
    };

    publishIfConnected(topics.powerGenerator, JSON.stringify(payload), 1, true);
}

function schedulePublishPowerGeneratorState() {
    if (powerPublishDebounceTimer) {
        clearTimeout(powerPublishDebounceTimer);
    }

    powerPublishDebounceTimer = setTimeout(() => {
        publishPowerGeneratorState();
    }, 150);
}

function onPowerInputsChanged() {
    resetEnergyAccumulators();
    schedulePublishPowerGeneratorState();
}

inputVoltageEl.addEventListener('input', onPowerInputsChanged);
inputPhaseCurrentEl.addEventListener('input', onPowerInputsChanged);
inputNeutralCurrentEl.addEventListener('input', onPowerInputsChanged);
inputPowerFactorEl.addEventListener('input', onPowerInputsChanged);
inputFrequencyEl.addEventListener('input', onPowerInputsChanged);

setInterval(meterEnergyTick, ENERGY_TICK_MS);

handleMainDisplay('0000000');
handleNumDisplay('00');
handleIcons('0');
handleBacklight('0');
clearMainSeparators();
resetEnergyAccumulators();
