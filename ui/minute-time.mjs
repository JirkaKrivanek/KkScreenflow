export function minuteTime(seconds) {
    const whole = Math.floor(seconds);
    const minutes = String(Math.floor(whole / 60)).padStart(2, '0');
    return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}
