// Pure session state. One deadline per activity, shared by every display.
// Keep subsecond remainders when pausing and catch up in one step after sleep.
export function remaining(run, now) {
    return Math.max(0, run.paused ? run.remaining : run.end - now);
}

export function durationText(ms) {
    const seconds = Math.ceil(ms/1000);
    const digits = n=>String(n).padStart(2,'0');
    return digits(Math.floor(seconds/60))+':'+digits(seconds%60);
}

export function begin(duration, now, rest=false) {
    return {duration,end:now+duration,paused:false,rest};
}

export function pauseResume(run, now) {
    const ms = remaining(run,now);
    if (!ms) return;
    if (run.paused) run.end = now + ms;
    else run.remaining = ms;
    run.paused = !run.paused;
}

export function expire(runs, now, autoBreak) {
    const events = [];
    for (const [key,run] of Object.entries(runs)) {
        if (run.paused || run.end>now) continue;
        if (key==='focus' && !run.rest && autoBreak) {
            const rest = begin(300000,run.end,true);
            if (rest.end>now) {
                runs.focus = rest;
                events.push('break');
                continue;
            }
        }
        delete runs[key];
        events.push(run.rest ? 'rested' : key);
    }
    return events;
}

export function stashList(existing, incoming) {
    return [...new Set([...incoming,...existing])];
}
