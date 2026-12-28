import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {box, button, center, connect, icon, label, launch, row} from './support.js';
import {parseAppointment} from './model.js';

const flex = {x_expand:true};
const short = (title,style='') => {
    const item = label(title,style,flex);
    item.clutter_text.single_line_mode = true;
    return item;
};

function condition(code, day) {
    if (code === 0) return [day ? 'clear' : 'clear-night','Clear'];
    if (code <= 2) return [day ? 'few-clouds' : 'few-clouds-night','Partly cloudy'];
    if (code === 3) return ['overcast','Cloudy'];
    if (code <= 48) return ['fog','Fog'];
    if (code <= 57) return ['showers-scattered','Drizzle'];
    if (code <= 67 || (code >= 80 && code <= 82)) return ['showers','Rain'];
    if (code <= 86) return ['snow','Snow'];
    if (code >= 95) return ['storm','Thunderstorms'];
    return ['few-clouds','Weather'];
}

export function weatherSymbol(code,day) {
    return 'weather-'+condition(code,day)[0]+'-symbolic';
}

const degrees = n => Number.isFinite(n) ? Math.round(n)+'°' : '—';

export function renderWeather(pane, host, full) {
    const city = pane.owner.settings.get_string('weather-city').trim();
    const reading = pane.feed.readings.get('weather');
    const data = reading?.value;
    if (reading && host.lastWeather === reading && host.stale === data?.stale &&
        host.clock24 === pane.owner.clock24) return;
    host.lastWeather = reading;
    host.stale = data?.stale;
    host.clock24 = pane.owner.clock24;
    host.destroy_all_children();
    if (!data) {
        const state = !city ? 'Choose a weather city' : reading ? 'Weather unavailable' : 'Checking weather…';
        pane.action(state,'weather-few-clouds-symbolic',()=>{
            if (city && reading) pane.owner.requestWeather(true);
            else pane.preferences();
        },city && reading ? 'view-refresh-symbolic' : null,host);
        if (full) pane.action('Weather settings','preferences-system-symbolic',()=>pane.preferences(),null,host);
        return;
    }
    const {current,hours,days} = data;
    const status = condition(current.weather_code,current.is_day)[1];
    const info = box('lu-sky-info',true,{...flex,y_align:center});
    const headline = row(label(degrees(current.temperature_2m),'lu-weather-now'),short(status,'lu-hour-temp'));
    info.add_child(headline);
    info.add_child(short(data.city+(data.stale?' · Offline':''),'lu-weather-city'));
    const summary = row(icon(weatherSymbol(current.weather_code,current.is_day),full ? 42 : 30),info);
    summary.x_expand = true;
    const forecast = box('lu-hours');
    for (const hour of hours.slice(1,full?7:4)) {
        const item = box('lu-hour',true,{x_expand:true});
        const h = Number(hour.time.slice(11,13));
        const time = pane.owner.clock24 ? hour.time.slice(11,16) : (h%12||12)+(h<12?'a':'p');
        item.add_child(label(time,'lu-hour-time',{x_align:center}));
        const symbol = icon(weatherSymbol(hour.weather_code,hour.is_day),16);
        symbol.x_align = center;
        item.add_child(symbol);
        item.add_child(label(degrees(hour.temperature_2m),'lu-hour-temp',{x_align:center}));
        forecast.add_child(item);
    }
    if (!full) {
        summary.add_child(forecast);
        host.add_child(button('Forecast for '+data.city,summary,()=>pane.jump('weather'),'lu-sky'));
        return;
    }
    summary.add_style_class_name('lu-sky');
    host.add_child(summary);
    const metrics = box('lu-hours');
    const rain = hours[0].precipitation_probability;
    for (const [caption,value] of [['Feels like',degrees(current.apparent_temperature)],
        ['High / low',degrees(days[0].temperature_2m_max)+' / '+degrees(days[0].temperature_2m_min)],
        ['Rain',Number.isFinite(rain)?rain+'%':'—']]) {
        const tile = box('lu-city',true,flex);
        tile.add_child(label(value,'lu-value'));
        tile.add_child(label(caption,'lu-legend'));
        metrics.add_child(tile);
    }
    host.add_child(metrics);
    host.add_child(forecast);
    for (const day of days.slice(1)) {
        const date = GLib.DateTime.new_from_iso8601(day.time+'T12:00:00Z',null);
        const line = row(label(date.format('%a'),'lu-value',{width:36*pane.scale}),
            icon(weatherSymbol(day.weather_code,true),16),short(condition(day.weather_code,true)[1],'lu-caption'),
            label(degrees(day.temperature_2m_max)+' / '+degrees(day.temperature_2m_min),'lu-value'));
        line.add_style_class_name('lu-event-row');
        host.add_child(line);
    }
    host.add_child(label('Open-Meteo · '+current.time.slice(11,16)+' local time','lu-legend'));
    pane.action('Weather settings','preferences-system-symbolic',()=>pane.preferences(),null,host);
}

function dayAt(date,offset=0) {
    return new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset);
}

function format(date,pattern) {
    return GLib.DateTime.new_from_unix_local(Math.floor(date.getTime()/1000)).format(pattern).trim();
}

export class Agenda {
    constructor(pane, host, full) {
        this.pane = pane;
        this.full = full;
        this.selected = dayAt(new Date());
        this.source = Main.panel.statusArea.dateMenu?._eventSource;
        this.heading = short('', 'lu-day-title');
        const header = row(this.heading);
        if (full) {
            for (const [title,step] of [['Previous month',-1],['Today',0],['Next month',1]]) {
                const child = step ? icon(step<0?'go-previous-symbolic':'go-next-symbolic',14) : label(title,'lu-caption');
                header.add_child(button(title,child,()=>this.month(step),'lu-day-arrow'));
            }
        } else {
            header.add_child(icon('view-fullscreen-symbolic',14));
        }
        header.x_expand = true;
        host.add_child(full ? header : button('Open calendar',header,()=>pane.jump('calendar'),'lu-week-open'));
        this.grid = box('lu-day-grid',true);
        this.agenda = box('lu-day-grid',true);
        host.add_child(this.grid);
        host.add_child(this.agenda);
        this.cells = [];
        if (full) this.editor(host);
    }

    prepareWeek() {
        // Allocate the seven date buttons but leave events to show().
        this.today = this.selected;
        this.build();
    }

    show() {
        const previousDay = this.today;
        this.today = dayAt(new Date());
        if (!this.full) this.selected = this.today;
        if (this.source) {
            const previous = [this.source._lastRequestBegin,this.source._lastRequestEnd];
            this.pane.cleanup.push(()=>{
                if (previous.every(Boolean) && this.source._lastRequestBegin === this.begin)
                    this.source.requestRange(...previous);
            });
            connect(this.source,'changed',()=>this.refresh(),this.pane.cleanup);
        }
        if (this.cells.length && +previousDay === +this.today) {
            this.requestRange();
            this.refresh();
        } else this.build();
    }

    requestRange() {
        // GNOME often already has this entire week in its month cache.
        if (this.source?._lastRequestBegin <= this.begin && this.source?._lastRequestEnd >= this.end)
            return;
        this.source?.requestRange(this.begin,this.end);
    }

    month(step) {
        const {selected} = this;
        this.selected = step ? new Date(selected.getFullYear(),selected.getMonth()+step,1) : dayAt(new Date());
        this.build();
    }

    checkDate() {
        const now = dayAt(new Date());
        if (+now === +this.today) return;
        if (+this.selected === +this.today) this.selected = now;
        this.today = now;
        this.build();
    }

    build() {
        const month = new Date(this.selected.getFullYear(),this.selected.getMonth(),1);
        const first = this.full ? month : this.selected;
        this.begin = dayAt(first,-first.getDay());
        this.end = dayAt(this.begin,this.full?49:7);
        this.heading.text = this.full ? format(month,'%B %Y') : 'This week';
        this.grid.destroy_all_children();
        this.cells = [];
        const days = box('lu-week');
        this.grid.add_child(days);
        for (let i=0;i<7;i++) days.add_child(label(format(dayAt(this.begin,i),'%a'),'lu-weekday',flex));
        let week;
        for (let i=0;i<(this.full?42:7);i++) {
            if (i%7===0) {
                week = box('lu-week');
                this.grid.add_child(week);
            }
            const date = dayAt(this.begin,i);
            const content = box('',true);
            const number = label(String(date.getDate()),'lu-day-number',{x_align:center});
            const dots = label('','lu-event-dots',{x_align:center});
            // Only the number is highlighted. The dots remain part of the hit target.
            content.add_child(new St.Bin({style_class:'lu-day-face',child:number,x_expand:true}));
            content.add_child(dots);
            const pick = button(format(date,'%A, %e %B'),content,()=>{
                this.selected = date;
                if (this.full && date.getMonth() !== month.getMonth()) this.build();
                else this.refresh();
            },'lu-day');
            // St.Button centers its child at the natural width of the digits.
            content.x_align = Clutter.ActorAlign.FILL;
            content.x_expand = true;
            pick.x_expand = true;
            if (+date === +this.today) pick.add_style_class_name('today');
            if (this.full && date.getMonth() !== month.getMonth()) pick.add_style_class_name('other');
            week.add_child(pick);
            this.cells.push({pick,dots,date});
        }
        if (!this.pane.dead) {
            this.requestRange();
            this.refresh();
        }
    }

    refresh() {
        if (this.pane.dead) return;
        const items = this.source?.getEvents(this.begin,this.end) ?? [];
        const selected = this.selected;
        const tomorrow = dayAt(selected,1);
        const onDay = (event,day,end) => event.date < end && (event.end > day || event.date >= day);
        for (const {pick,dots,date} of this.cells) {
            if (+date === +selected) pick.add_style_class_name('selected');
            else pick.remove_style_class_name('selected');
            const end = dayAt(date,1);
            let count = 0;
            for (const event of items) {
                if (event.date >= end || count === 3) break;
                if (onDay(event,date,end)) count++;
            }
            dots.text = '•'.repeat(Math.min(count,3));
        }
        this.agenda.destroy_all_children();
        const events = items.filter(event=>onDay(event,selected,tomorrow));
        const heading = +selected === +this.today ? 'Today' : format(selected,'%a, %-d %b');
        if (this.full) this.agenda.add_child(label(heading,'lu-day-title'));
        if (!events.length) this.agenda.add_child(label(this.full ? 'No events scheduled' : 'No events · '+heading,'lu-legend'));
        const display = (event,upcoming=false)=>{
            const start = event.date;
            const time = start <= dayAt(start) && event.end >= dayAt(start,1) ? 'All day' :
                format(start,this.pane.owner.clock24 ? '%H:%M' : '%l:%M %p');
            const when = upcoming ? format(start,'%a %-d')+'  '+time : time;
            const line = row(label(when,'lu-legend',{width:(upcoming?100:66)*this.pane.scale}),
                short(event.summary || 'Event','lu-value'));
            line.add_style_class_name('lu-event-row');
            return line;
        };
        if (this.full && events.length>3) {
            const scroll = new St.ScrollView({overlay_scrollbars:true,style:'max-height: 106px;'});
            scroll.set_policy(St.PolicyType.NEVER,St.PolicyType.AUTOMATIC);
            const list = box('lu-day-grid',true);
            for (const event of events) list.add_child(display(event));
            scroll.child = list;
            this.agenda.add_child(scroll);
        } else {
            const now = new Date();
            const visible = this.full ? events : events.filter(event=>event.end >= now || +selected !== +this.today);
            for (const event of (visible.length ? visible : events).slice(0,this.full?3:1))
                this.agenda.add_child(display(event));
        }
        if (!this.full) return;
        const next = items.find(event=>event.date >= tomorrow);
        if (next) {
            this.agenda.add_child(label('Coming up','lu-legend'));
            this.agenda.add_child(display(next,true));
        }
    }

    editor(host) {
        const entry = new St.Entry({hint_text:'Dentist Friday 3pm',style_class:'lu-add',can_focus:true,x_expand:true});
        const note = short('One hour · Personal calendar','lu-legend');
        const save = button('Add event',icon('list-add-symbolic',16),()=>submit(),'lu-side');
        const submit = ()=>{
            if (this.saving) return;
            const event = parseAppointment(entry.get_text(),this.selected);
            if (!event) {
                note.text = 'Enter a title and time, e.g. Lunch 12:30';
                return;
            }
            if (this.pending !== event.start) {
                this.pending = event.start;
                note.text = format(new Date(event.start*1000),'%a, %-d %b · %H:%M')+' · Press + again to save locally';
                return;
            }
            this.saving = true;
            entry.reactive = false;
            entry.clutter_text.editable = false;
            note.text = 'Saving…';
            let process;
            try {
                process = Gio.Subprocess.new(['/usr/bin/python3','-B',this.pane.owner.path+'/event.py'],
                    Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            } catch {
                this.saving = false;
                entry.reactive = entry.clutter_text.editable = true;
                note.text = 'Calendar service unavailable';
                return;
            }
            process.communicate_utf8_async(JSON.stringify(event),null,(proc,result)=>{
                let saved = false;
                try {
                    proc.communicate_utf8_finish(result);
                    saved = proc.get_successful();
                } catch { /* The calendar service may be unavailable. */ }
                this.saving = false;
                this.pending = null;
                if (this.pane.dead) return;
                entry.reactive = true;
                entry.clutter_text.editable = true;
                if (saved) {
                    this.selected = dayAt(new Date(event.start*1000));
                    this.build();
                    entry.set_text('');
                }
                note.text = saved ? 'Saved to Personal' : 'Could not save to Personal';
            });
        };
        entry.clutter_text.connect('text-changed',()=>{
            this.pending = null;
            note.text = 'One hour · Personal calendar';
        });
        entry.clutter_text.connect('activate',submit);
        host.add_child(row(entry,save));
        host.add_child(note);
        host.add_child(button('Link a calendar',label('Link a calendar','lu-caption'),()=>{
            this.pane.owner.close(true);
            launch(['gnome-control-center','online-accounts']);
        },'lu-day-arrow'));
    }
}
