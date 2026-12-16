import { AfterViewInit, Component, ElementRef, inject, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Store } from '@ngrx/store';
import { Observable, Subscription } from 'rxjs';
import { MenuComponent } from '../../shared/components/menu/menu.component';
import { KeyClickService } from '../../shared/services/key-click.service';
import { SpaceAudioService } from '../services/space-audio.service';
import { gameOver, incrementScore, pause, resetScore } from '../../shared/state/shared-actions';
import { isGameOver, isPaused, score } from '../../shared/state/shared-selectors';
import { PreviewComponent } from './preview.component';
import { ABILITIES, FUSIONS, HULLS, ICONS, LEVELS, ORDER, PERKS } from './campaign';

/** type: -1 asteroid, -2 shard, 0..9 see LEVELS */
interface Foe { x: number; y: number; r: number; type: number; vx: number; vy: number; hp: number; age: number; cd: number; elite?: boolean; }
interface Shot { x: number; y: number; vx: number; vy: number; r: number; hostile: boolean; color: string; dmg: number; pierce: number; mine?: boolean; life: number; hit: Set<object>; seek: number; pol: number; boom?: boolean; }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string; }
interface Ring { x: number; y: number; r: number; max: number; color: string; }
interface Boss { x: number; y: number; hp: number; max: number; t: number; cd: number; angle: number; beam: number; real: number; pods: number[]; ring: number; call: number; }

@Component({
  selector: 'app-board',
  standalone: true,
  imports: [ AsyncPipe, MenuComponent, PreviewComponent ],
  templateUrl: './board.component.html',
  styleUrl: './board.component.scss',
})
export class BoardComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('stage', { static: true }) stage!: ElementRef<HTMLElement>;

  readonly levels = LEVELS;
  readonly icons = ICONS;
  arsenal = false;
  readonly abilities = ABILITIES;
  readonly perkList = PERKS;
  private readonly store = inject(Store);
  private readonly zone = inject(NgZone);
  private readonly keyClick = inject(KeyClickService);
  readonly audio = inject(SpaceAudioService);

  isPaused$!: Observable<boolean>;
  isGameOver$!: Observable<boolean>;
  level = 0;
  phase: 'play' | 'pick' | 'won' = 'play';
  offers: typeof PERKS = [];
  perks: Record<string, number> = {};
  unlocked = 0;
  keys = [ '1', '2', '3', '4', '5', '6', '7', '8', '9' ];
  rebinding: number | null = null;
  settingsOpen = false;
  shakeOn = true;
  lives = 5;
  kills = 0;
  scoreValue = 0;

  private ctx!: CanvasRenderingContext2D;
  private readonly subs: Subscription[] = [];
  private readonly player = { x: 0, y: 0, tx: 0, ty: 0, r: 14, safe: 0 };
  private foes: Foe[] = [];
  private shots: Shot[] = [];
  private sparks: Spark[] = [];
  private rings: Ring[] = [];
  private heals: { x: number; y: number }[] = [];
  private boss: Boss | null = null;
  private cooldowns = ABILITIES.map(() => 0);
  private fx = { slow: 0, freeze: 0, beam: 0, reflect: 0, over: 0 };
  private shiftHeld = false;
  private mouseFocus = false;
  private polarity = 0;
  private charge = 0;
  private eliteDone = false;
  private swarmT = 0;
  private healT = 12;
  private railT = 0;
  private frame = 0;
  private last = 0;
  private spawnT = 1;
  private fireT = 0;
  private shieldT = 0;
  private shield = false;
  private shake = 0;
  private flash = 0;
  private firing = false;
  private paused = false;
  private over = false;

  get maxLives(): number { return 5 + this.perk('hull'); }
  get goal(): number { return 12 + this.level; }
  private get w(): number { return this.canvas.nativeElement.width; }
  private get h(): number { return this.canvas.nativeElement.height; }
  perk(id: string): number { return this.perks[id] ?? 0; }

  get focusing(): boolean { return this.perk('focus') > 0 && (this.shiftHeld || this.mouseFocus); }
  fused(i: number): boolean { return this.perk(FUSIONS[i].a) > 0 && this.perk(FUSIONS[i].b) > 0; }
  get fusionNames(): string[] { return FUSIONS.filter((_, i) => this.fused(i)).map(f => f.name); }
  fusionHint(id: string): string {
    const f = FUSIONS.find(x => (x.a === id && this.perk(x.b) && !this.perk(id)) || (x.b === id && this.perk(x.a) && !this.perk(id)));
    return f ? `Fuses into ${f.name}!` : '';
  }
  private readonly onKeyUp = (e: KeyboardEvent): void => { if (e.key === 'Shift') this.shiftHeld = false; };

  ngOnInit(): void {
    window.addEventListener('keyup', this.onKeyUp);
    this.ctx = this.canvas.nativeElement.getContext('2d')!;
    this.store.dispatch(resetScore());
    this.isPaused$ = this.store.select(isPaused);
    this.isGameOver$ = this.store.select(isGameOver);
    this.subs.push(
      this.store.select(score).subscribe(v => this.scoreValue = v),
      this.isPaused$.subscribe(v => { this.paused = v; this.firing = false; this.run(); }),
      this.isGameOver$.subscribe(v => { this.over = v; this.run(); }),
      this.keyClick.keyPress$.subscribe(),
    );
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('fullscreenchange', this.resize);
  }

  ngAfterViewInit(): void { this.resize(); this.run(); }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('fullscreenchange', this.resize);
    this.subs.forEach(s => s.unsubscribe());
  }

  toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void this.stage.nativeElement.requestFullscreen?.();
  }

  setVolume(e: Event): void {
    this.audio.volume = Number((e.target as HTMLInputElement).value);
    this.audio.prime();
  }

  movePlane(e: PointerEvent): void {
    this.mouseFocus = (e.buttons & 2) !== 0;
    const b = this.canvas.nativeElement.getBoundingClientRect();
    this.player.tx = this.clamp((e.clientX - b.left) * this.w / b.width, 20, this.w - 20);
    this.player.ty = this.clamp((e.clientY - b.top) * this.h / b.height, 20, this.h - 20);
  }

  startFiring(e: PointerEvent): void {
    e.preventDefault();
    this.audio.prime();
    this.movePlane(e);
    this.firing = true;
    this.canvas.nativeElement.focus({ preventScroll: true });
    this.canvas.nativeElement.setPointerCapture?.(e.pointerId);
  }

  stopFiring(): void { this.firing = false; this.mouseFocus = false; }

  fireKey(e: KeyboardEvent, down: boolean): void {
    if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); this.firing = down; }
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const key = e.code.startsWith('Digit') ? e.code.slice(5) : e.key.toLowerCase();
    if (key === 'shift') this.shiftHeld = true;
    if (this.rebinding !== null) {
      if (key !== 'escape' && key !== ' ' && key !== 'shift') {
        const other = this.keys.indexOf(key);
        if (other >= 0) this.keys[other] = this.keys[this.rebinding];
        this.keys[this.rebinding] = key;
      }
      this.rebinding = null;
      return;
    }
    if (e.repeat) return;
    const i = this.keys.indexOf(key);
    if (i >= 0) this.useAbility(i);
    else if (key === 'q') this.polarity = 1 - this.polarity;
    else if (key === 'p') this.store.dispatch(pause());
  };

  useAbility(i: number): void {
    if (i >= this.unlocked || this.cooldowns[i] > 0 || this.paused || this.over || this.settingsOpen || this.phase !== 'play') return;
    this.cooldowns[i] = ABILITIES[i].cd;
    const p = this.player;
    this.ring(p.x, p.y, '#55f2ff', 160);
    this.audio.play('pickup');
    if (i === 0) {
      this.shots = this.shots.filter(s => !s.hostile);
      this.ring(p.x, p.y, '#ffffff', 900);
      [ ...this.foes ].forEach(f => this.hurt(f, 2));
      this.flash = .5;
    }
    if (i === 1) p.safe = 3;
    if (i === 2) this.fx.freeze = 3;
    if (i === 3) for (let k = -4; k <= 4; k++) this.shot(p.x, p.y, k * 90, -380, false, '#ffd23f', 4);
    if (i === 4) this.fx.slow = 6;
    if (i === 5) this.fx.beam = 2.5;
    if (i === 6) this.lives = Math.min(this.maxLives, this.lives + 1);
    if (i === 7) this.fx.reflect = 3;
    if (i === 8) this.fx.over = 6;
    this.refresh();
  }

  pick(id: string): void {
    this.perks[id] = this.perk(id) + 1;
    this.level++;
    this.kills = 0;
    this.lives = this.maxLives;
    this.foes = []; this.shots = []; this.heals = [];
    this.eliteDone = false; this.charge = 0;
    this.cooldowns.fill(0);
    this.fx = { slow: 0, freeze: 0, beam: 0, reflect: 0, over: 0 };
    this.shield = this.perk('shield') > 0;
    this.spawnT = 1.5;
    this.phase = 'play';
    this.canvas.nativeElement.focus({ preventScroll: true });
  }

  restart(): void { location.reload(); }

  private refresh(): void { this.zone.run(() => undefined); }

  private run(): void {
    cancelAnimationFrame(this.frame);
    this.last = 0;
    if (!this.paused && !this.over) this.zone.runOutsideAngular(() => this.frame = requestAnimationFrame(this.tick));
  }

  private readonly tick = (time: number): void => {
    const dt = this.last ? Math.min((time - this.last) / 1000, .04) : .016;
    this.last = time;
    if (this.phase === 'play' && !this.settingsOpen) this.update(dt);
    this.draw(time / 1000);
    if (!this.paused && !this.over) this.frame = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    const p = this.player;
    const follow = 1 - Math.exp(-(this.focusing ? 5 : 13) * dt);
    p.x += (p.tx - p.x) * follow;
    p.y += (p.ty - p.y) * follow;
    p.safe = Math.max(0, p.safe - dt);
    (Object.keys(this.fx) as (keyof typeof this.fx)[]).forEach(k => this.fx[k] = Math.max(0, this.fx[k] - dt));
    this.cooldowns = this.cooldowns.map(c => Math.max(0, c - dt));
    const et = this.fx.freeze > 0 ? 0 : dt * (this.fx.slow > 0 ? .4 : 1);

    if (this.perk('shield') && !this.shield && (this.shieldT -= dt) <= 0) this.shield = true;
    if ((this.fireT -= dt) <= 0 && this.firing) {
      this.fire();
      this.fireT = .17 * Math.pow(.72, this.perk('rapid')) * (this.fx.over > 0 ? .5 : 1);
    }
    // Supply drop: a heal floats in every 14s while you are damaged.
    if ((this.healT -= dt) <= 0 && this.lives < this.maxLives) {
      this.healT = 14;
      this.heals.push({ x: 40 + Math.random() * (this.w - 80), y: -10 });
    }
    if (this.fused(0) && this.firing && (this.swarmT -= dt) <= 0) {
      this.swarmT = 1.3;
      for (let k = -3; k <= 3; k++) this.shot(p.x, p.y, k * 130, -300, false, '#c7ff38', 2);
    }
    if (this.fused(1) && this.firing && (this.railT -= dt) <= 0) {
      this.railT = 1.6;
      this.shot(p.x, p.y - 20, 0, -800, false, '#ffae57', 8);
      Object.assign(this.shots[this.shots.length - 1], { r: 11, pierce: 9, boom: true });
    }
    const elite = this.foes.some(f => f.elite);
    if (!this.boss && !elite) {
      if (!this.eliteDone && this.kills >= this.goal / 2) {
        this.eliteDone = true;
        this.spawn(this.level, this.w / 2);
        Object.assign(this.foes[this.foes.length - 1], { elite: true, r: 34, hp: 30 + this.level * 8 });
        this.audio.play('boss');
      } else if (this.kills >= this.goal) this.spawnBoss();
      else if ((this.spawnT -= et) <= 0) {
        const roll = Math.random();
        this.spawn(roll < .2 ? -1 : roll < .65 ? this.level : Math.floor(Math.random() * (this.level + 1)));
        this.spawnT = 1.1 + Math.random() * .5;
      }
    }
    if (this.fx.beam > 0) {
      this.foes.filter(f => Math.abs(f.x - p.x) < f.r + 18 && f.y < p.y).forEach(f => this.hurt(f, 12 * dt));
      if (this.boss && Math.abs(this.boss.x - p.x) < 60) this.hurtBoss(30 * dt);
    }
    if (et > 0) { this.updateFoes(et); this.updateBoss(et, dt); }
    this.updateShots(dt, et);
    this.heals = this.heals.filter(heal => {
      heal.y += 70 * dt;
      if (Math.hypot(heal.x - p.x, heal.y - p.y) > 28) return heal.y < this.h + 20;
      this.lives = Math.min(this.maxLives, this.lives + 1);
      this.ring(p.x, p.y, '#5dff8f', 70);
      this.audio.play('pickup');
      this.refresh();
      return false;
    });
    this.sparks = this.sparks.filter(s => { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .97; s.vy *= .97; return (s.life -= dt) > 0; });
    this.rings = this.rings.filter(r => (r.r += (r.max - r.r) * 7 * dt + 30 * dt) < r.max);
    this.shake = Math.max(0, this.shake - 40 * dt);
    this.flash = Math.max(0, this.flash - 2 * dt);
  }

  private fire(): void {
    const p = this.player;
    const color = this.fx.over > 0 ? '#ffd23f' : '#55f2ff';
    const dmg = 1 + .5 * this.perk('damage');
    const tight = this.focusing ? .25 : 1;
    const add = (x: number, vx: number) => this.shot(x, p.y - 14, vx * tight, -600, false, color, dmg * (this.focusing ? 1.25 : 1));
    add(p.x - 6, -10); add(p.x + 6, 10);
    for (let i = 1; i <= this.perk('spread'); i++) { add(p.x, -130 * i); add(p.x, 130 * i); }
    for (let i = 1; i <= this.perk('wing'); i++) { add(p.x - 30 * i, 0); add(p.x + 30 * i, 0); }
    this.burst(p.x, p.y - 18, color, 2);
    this.audio.play('fire');
  }

  private shot(x: number, y: number, vx: number, vy: number, hostile: boolean, color: string, dmg = 1, mine = false): void {
    const pol = Math.floor(performance.now() / 1500) % 2;
    if (hostile && this.perk('polarity')) color = pol ? '#ff3fd0' : '#ffe14a';
    this.shots.push({ pol, seek: hostile ? 0 : this.perk('homing'), x, y, vx, vy, r: mine ? 10 : hostile ? 5 : 3, hostile, color, dmg, mine, pierce: hostile ? 0 : this.perk('pierce'), life: mine ? 7 : 9, hit: new Set() });
  }

  private aim(x: number, y: number, speed: number, offset = 0, color = '#ff7138'): void {
    const a = Math.atan2(this.player.y - y, this.player.x - x) + offset;
    this.shot(x, y, Math.cos(a) * speed, Math.sin(a) * speed, true, color);
  }

  private radial(x: number, y: number, count: number, start: number, color: string, gap = 0): void {
    for (let i = gap; i < count; i++) {
      const a = start + i / count * Math.PI * 2;
      this.shot(x, y, Math.cos(a) * 135, Math.sin(a) * 135, true, color);
    }
  }

  private spawn(type: number, x = 30 + Math.random() * (this.w - 60), y = -20): void {
    const hp = type < 0 ? 1 : type === 2 || type === 8 ? 4 : type === 3 || type === 6 ? 3 : 2;
    this.foes.push({ x, y, type, hp, r: type === -2 ? 9 : 17, vx: 0, vy: type === -2 ? 140 : 75, age: 0, cd: 1.4 });
  }

  private updateFoes(dt: number): void {
    const p = this.player;
    for (const f of [ ...this.foes ]) {
      f.age += dt;
      f.cd -= dt;
      if (f.elite && f.type !== 6 && f.y > this.h * .22) {
        f.vy = 0;
        if (f.type !== 1 && f.type !== 7) f.vx = Math.sin(f.age) * 110;
      }
      if (f.type === 1) f.vx = Math.cos(f.age * 3) * 170;
      if (f.type === 7) f.vx = (this.w - p.x - f.x) * 2;
      if (f.type === 6 && f.y > this.h * .18 && f.age < 90) {
        f.vx = f.vy = 0;
        if (f.cd <= -1) {
          const a = Math.atan2(p.y - f.y, p.x - f.x);
          f.vx = Math.cos(a) * 430; f.vy = Math.sin(a) * 430; f.age = 100;
        }
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.cd <= 0 && f.type >= 0 && f.type !== 6 && f.y > 0) {
        f.cd = 1.8;
        if (f.type === 4) {
          this.ring(f.x, f.y, '#38ffd0', 40);
          f.x = 30 + Math.random() * (this.w - 60);
          this.ring(f.x, f.y, '#38ffd0', 40);
        }
        if (f.type === 5) this.shot(f.x, f.y, 0, 35, true, '#ffd23f', 1, true);
        else if (f.type !== 9 || this.visible(f)) this.aim(f.x, f.y, 180);
        if (f.elite) [ -.35, .35 ].forEach(o => this.aim(f.x, f.y, 160, o));
      }
      const touch = Math.hypot(f.x - p.x, f.y - p.y) < f.r + p.r * .7;
      if (touch) this.damage();
      const gone = f.y > this.h + 30 || f.y < -60 || f.x < -60 || f.x > this.w + 60;
      if (f.elite && gone) Object.assign(f, { x: this.w / 2, y: -20, vx: 0, vy: 75, age: 0, cd: 1.4 });
      else if (gone || (touch && !f.elite)) this.foes.splice(this.foes.indexOf(f), 1);
    }
  }

  private visible(f: Foe): boolean { return f.type !== 9 || f.age % 2.4 > 1.1; }

  private hurt(f: Foe, dmg: number): void {
    if (!this.foes.includes(f)) return;
    f.hp -= dmg;
    if (f.hp > 0) return;
    this.foes.splice(this.foes.indexOf(f), 1);
    const color = f.type < 0 ? '#ffae57' : LEVELS[f.type][2];
    this.burst(f.x, f.y, color, 28);
    this.ring(f.x, f.y, color, 55);
    this.shake = Math.max(this.shake, 4);
    this.audio.play('hit');
    if (f.type === 3) for (const d of [ -1, 1 ]) { this.spawn(-2, f.x + d * 20, f.y); this.foes[this.foes.length - 1].vx = d * 90; }
    if ((f.elite || Math.random() < .12) && this.lives < this.maxLives) this.heals.push({ x: f.x, y: f.y });
    if (!this.boss) this.kills++;
    this.zone.run(() => this.store.dispatch(incrementScore({ incrementValue: 25 })));
  }

  private spawnBoss(): void {
    const max = 110 + this.level * 45;
    this.boss = { x: this.w / 2, y: -60, hp: max, max, t: 0, cd: 1.5, angle: 0, beam: this.w / 2, real: 1, ring: 3, call: 4, pods: ORDER[this.level] === 7 ? [] : [ max * .12, max * .12 ] };
    this.foes = [];
    this.flash = .3;
    this.audio.play('boss');
  }

  /** Which trick the boss is using right now. */
  private trick(b: Boss): number { return this.level < 9 ? ORDER[this.level] : [ 0, 1, 4, 5, 6, 8 ][Math.floor(b.t / 7) % 6]; }
  private open(b: Boss): boolean { return this.trick(b) !== 2 || b.t % 5 > 1.8; }
  private mirageX(b: Boss, i: number): number { return this.trick(b) === 7 ? this.clamp(b.x + (i - 1) * this.w * .3, 60, this.w - 60) : b.x; }

  private updateBoss(dt: number, real: number): void {
    const b = this.boss;
    if (!b) return;
    const p = this.player;
    const g = this.trick(b);
    const color = LEVELS[this.level][2];
    b.t += dt;
    b.cd -= dt;
    // Movement changes every 6s: figure eight, loop, swoop, hops.
    const m = b.t * .9;
    const rise = this.h * .11;
    const [ dx, y ] = [
      [ Math.sin(m), 100 + Math.sin(m * 2) * rise ],
      [ Math.cos(m * 1.3) * .6, 100 + rise + Math.sin(m * 1.3) * rise ],
      [ Math.sin(m * .7), 95 + Math.pow(Math.max(0, Math.sin(m * 1.2)), 3) * this.h * .28 ],
      [ Math.sign(Math.sin(m * 1.5)) * .75, 95 + Math.abs(Math.sin(m * 3)) * rise ],
    ][(this.level + Math.floor(b.t / 6)) % 4];
    if (g !== 4) b.x += (this.w / 2 + dx * this.w * (g === 7 ? .08 : .32) - b.x) * 2 * dt + Math.sin(b.t * 11) * 25 * dt;
    b.y += (y - b.y) * 2 * dt;
    if (g === 7) b.real = Math.floor(b.t / 4) % 3;
    if (g === 8) { p.x += Math.sign(b.x - p.x) * 550 * real; p.y -= 350 * real; }
    if (g === 6) {
      const c = b.t % 3.2;
      if (c < 1) b.beam += (p.x - b.beam) * 6 * dt;
      if (c > 1.6 && c < 2.4 && Math.abs(p.x - b.beam) < 30) this.damage();
    }
    if (Math.hypot(b.x - p.x, b.y - p.y) < 55) this.damage();
    // The boss re-tests this level's new enemy.
    if ((b.call -= dt) <= 0) {
      b.call = 7;
      if (this.foes.length < 2) this.spawn(this.level, b.x, b.y);
    }
    // Phase two: a slow ring with a gap to slip through.
    if (b.hp < b.max / 2 && (b.ring -= dt) <= 0) {
      b.ring = g === 1 || g === 2 ? 7 : 3.5;
      this.radial(b.x, b.y, 18, Math.random() * 6, '#ffffff', 4);
    }
    if (b.cd > 0) return;
    b.pods.forEach((hp, i) => { if (hp > 0 && g !== 1 && Math.random() < .5) this.aim(b.x + (i ? 66 : -66), b.y + 10, 170); });
    b.cd = [ 1.1, .24, 1.5, 1.6, 2.2, 1.3, 1.1, 1.4, 1.7 ][g];
    if (g === 0 || g === 6) [ -.3, 0, .3 ].forEach(o => this.aim(b.x, b.y + 30, 195, o, color));
    if (g === 1) { b.angle += .42; this.radial(b.x, b.y, 2, b.angle, color); }
    if (g === 2) this.radial(b.x, b.y, 9, b.t, color);
    if (g === 3) {
      if (this.foes.length < 4) this.spawn(Math.floor(Math.random() * (this.level + 1)), b.x, b.y);
      this.aim(b.x, b.y, 200, 0, color);
    }
    if (g === 4) {
      this.ring(b.x, b.y, color, 90);
      b.x = 80 + Math.random() * (this.w - 160);
      this.radial(b.x, b.y, 16, b.t, color);
    }
    if (g === 5) {
      for (let i = 0; i < 3; i++) this.shot(30 + Math.random() * (this.w - 60), b.y, 0, 55, true, color, 1, true);
      this.aim(b.x, b.y, 220, 0, color);
    }
    if (g === 7) [ 0, 1, 2 ].forEach(i => this.aim(this.mirageX(b, i), b.y + 30, 170, 0, color));
    if (g === 8) this.radial(b.x, b.y, 22, Math.random() * 6, color, 4);
  }

  private hurtBoss(dmg: number): void {
    const b = this.boss;
    if (!b || !this.open(b)) return;
    if (b.hp > b.max / 2 && b.hp - dmg <= b.max / 2) { this.flash = .6; this.shake = 16; this.ring(b.x, b.y, '#fff', 300); this.heals.push({ x: b.x, y: b.y }); }
    b.hp -= dmg;
    if (b.hp > 0) return;
    for (const c of [ LEVELS[this.level][2], '#ffffff', '#ffae57' ]) { this.burst(b.x, b.y, c, 70); this.ring(b.x, b.y, c, 120 + Math.random() * 250); }
    this.shake = 22; this.flash = .8;
    this.boss = null;
    this.shots = []; this.foes = []; this.firing = false;
    this.audio.play('bossDown');
    if (this.level === LEVELS.length - 1) this.phase = 'won';
    else {
      this.unlocked = this.level + 1;
      this.offers = PERKS.filter(k => this.perk(k.id) < (k.once ? 1 : 2)).sort(() => Math.random() - .5).slice(0, 3);
      this.phase = 'pick';
    }
    this.zone.run(() => this.store.dispatch(incrementScore({ incrementValue: 500 })));
  }

  private updateShots(dt: number, et: number): void {
    const p = this.player;
    const keep: Shot[] = [];
    for (const s of this.shots) {
      const t = s.hostile ? et : dt;
      if (!s.hostile && s.seek) {
        const target = this.boss ?? this.foes.find(f => f.y < s.y && Math.abs(f.x - s.x) < 160);
        if (target) s.vx += Math.sign(target.x - s.x) * 900 * s.seek * dt;
      }
      s.x += s.vx * t; s.y += s.vy * t; s.life -= t;
      if (s.life <= 0 || s.x < -20 || s.x > this.w + 20 || s.y < -20 || s.y > this.h + 20) continue;
      if (s.hostile) {
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        if (this.perk('polarity') && s.pol === this.polarity && !s.mine && d < 30) {
          this.burst(s.x, s.y, s.color, 5);
          if (++this.charge >= 10) {
            this.charge = 0;
            for (let k = -3; k <= 3; k++) {
              this.shot(p.x, p.y, k * 150, -250, false, '#fff', 3);
              this.shots[this.shots.length - 1].seek = 2;
            }
          }
          continue;
        }
        if (this.fused(2) && [ -30, 30 ].some(o => Math.hypot(s.x - p.x - o, s.y - p.y) < 14)) continue;
        if (this.perk('graze') && d < 34 && !s.hit.has(p)) {
          s.hit.add(p);
          this.cooldowns = this.cooldowns.map(c => Math.max(0, c - .5));
          this.burst(s.x, s.y, '#fff', 4);
        }
        if (d < s.r + p.r * (this.focusing ? .2 : .6)) {
          if (this.fx.reflect > 0) { s.hostile = false; s.vx *= -1.5; s.vy = -450; s.color = '#55f2ff'; s.dmg = 3; }
          else { this.damage(); continue; }
        }
        keep.push(s);
        continue;
      }
      const f = this.foes.find(o => !s.hit.has(o) && this.visible(o) && Math.hypot(s.x - o.x, s.y - o.y) < o.r + s.r);
      if (f) {
        s.hit.add(f);
        if (s.boom) { this.ring(s.x, s.y, s.color, 90); this.foes.filter(o => o !== f && Math.hypot(s.x - o.x, s.y - o.y) < 90).forEach(o => this.hurt(o, 4)); }
        const blocked = (f.type === 2 && f.age % 3 < 1.5) || (f.type === 8 && Math.hypot(s.x - f.x - Math.cos(f.age * 4) * 26, s.y - f.y - Math.sin(f.age * 4) * 26) < 18);
        this.burst(s.x, s.y, blocked ? '#6d8dff' : s.color, 4);
        if (!blocked) {
          this.hurt(f, s.dmg);
          if (this.perk('blast')) {
            this.ring(s.x, s.y, '#ffae57', 40);
            this.foes.filter(o => o !== f && Math.hypot(s.x - o.x, s.y - o.y) < 60).forEach(o => this.hurt(o, .5 * this.perk('blast')));
          }
        }
        if (blocked || s.pierce-- <= 0) continue;
      }
      const b = this.boss;
      if (b && !s.hit.has(b)) {
        const pod = b.pods.findIndex((hp, i) => hp > 0 && Math.hypot(s.x - b.x - (i ? 66 : -66), s.y - b.y - 10) < 18);
        if (pod >= 0) {
          this.burst(s.x, s.y, '#fff', 5);
          if ((b.pods[pod] -= s.dmg) <= 0) { this.ring(s.x, s.y, '#ffae57', 110); this.burst(s.x, s.y, '#ffae57', 40); this.audio.play('hit'); this.heals.push({ x: s.x, y: s.y }); }
          continue;
        }
        const i = [ 0, 1, 2 ].find(n => Math.hypot(s.x - this.mirageX(b, n), s.y - b.y) < 46);
        if (i !== undefined) {
          s.hit.add(b);
          this.burst(s.x, s.y, LEVELS[this.level][2], 5);
          if (this.trick(b) !== 7 || i === b.real) this.hurtBoss(s.dmg);
          if (s.pierce-- <= 0 || !this.open(b)) continue;
        }
      }
      keep.push(s);
    }
    // A boss kill clears the field, so only restore survivors while play continues.
    if (this.phase === 'play') this.shots = keep;
  }

  private damage(): void {
    const p = this.player;
    if (p.safe > 0 || this.over || this.phase !== 'play') return;
    p.safe = 1.2;
    this.shake = 12;
    this.burst(p.x, p.y, '#ff7138', 30);
    this.ring(p.x, p.y, '#ff7138', 80);
    this.audio.play('damage');
    if (this.shield) { this.shield = false; this.shieldT = 14 - 4 * this.perk('shield'); return; }
    this.lives--;
    this.zone.run(() => { if (this.lives <= 0) this.store.dispatch(gameOver()); });
  }

  private burst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count && this.sparks.length < 700; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 30 + Math.random() * 320;
      this.sparks.push({ x, y, color, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .2 + Math.random() * .6 });
    }
  }

  private ring(x: number, y: number, color: string, max: number): void { this.rings.push({ x, y, color, max, r: 4 }); }

  private line(x1: number, y1: number, x2: number, y2: number, color: string, width: number): void {
    const c = this.ctx;
    c.strokeStyle = color; c.lineWidth = width;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  }

  private circle(x: number, y: number, r: number, color: string, fill = false): void {
    const c = this.ctx;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { c.fillStyle = color; c.fill(); } else { c.strokeStyle = color; c.lineWidth = 2; c.stroke(); }
  }

  private hull(x: number, y: number, points: number[][], r: number, color: string): void {
    const c = this.ctx;
    c.beginPath();
    points.forEach(([ px, py ]) => c.lineTo(x + px * r, y + py * r));
    c.closePath();
    c.shadowColor = color; c.shadowBlur = 16;
    c.fillStyle = '#1b1020'; c.fill();
    c.strokeStyle = color; c.lineWidth = 2; c.stroke();
    c.shadowBlur = 0;
  }

  private draw(time: number): void {
    const c = this.ctx;
    const p = this.player;
    const accent = LEVELS[this.level][2];
    c.save();
    c.fillStyle = '#07090e';
    c.fillRect(0, 0, this.w, this.h);
    if (this.shakeOn && this.shake) c.translate((Math.random() - .5) * this.shake, (Math.random() - .5) * this.shake);
    for (let i = 0; i < 90; i++) {
      c.globalAlpha = .2 + i % 5 * .12;
      c.fillStyle = i % 7 ? '#d7efff' : accent;
      c.fillRect(i * 137.5 % this.w, (i * 71 + time * (20 + i % 4 * 18)) % this.h, 2, 2);
    }
    c.globalAlpha = 1;

    for (const f of this.foes) {
      c.globalAlpha = this.visible(f) ? 1 : .12;
      const color = f.type < 0 ? '#ffae57' : LEVELS[f.type][2];
      if (f.type < 0) this.circle(f.x, f.y, f.r, color); else this.hull(f.x, f.y, HULLS[f.type], f.r, color);
      if (f.type === 2 && f.age % 3 < 1.5) this.circle(f.x, f.y, f.r + 7, '#6d8dff');
      if (f.type === 8) this.circle(f.x + Math.cos(f.age * 4) * 26, f.y + Math.sin(f.age * 4) * 26, 8, color, true);
      if (f.type === 6 && f.cd < 0 && f.age < 90) this.line(f.x, f.y, p.x, p.y, 'rgba(255,75,75,.4)', 1);
    }
    c.globalAlpha = 1;

    const b = this.boss;
    if (b) {
      const outline = [ [ 0, 40 ], [ -27, 24 ], [ -56, 35 ], [ -47, 5 ], [ -70, -18 ], [ -34, -9 ], [ -23, -31 ], [ 0, -39 ], [ 23, -31 ], [ 34, -9 ], [ 70, -18 ], [ 47, 5 ], [ 56, 35 ], [ 27, 24 ] ];
      const mirage = this.trick(b) === 7;
      (mirage ? [ 0, 1, 2 ] : [ 0 ]).forEach(i => {
        const x = this.mirageX(b, i);
        this.hull(x, b.y, outline, 1, accent);
        for (let n = 0; n <= this.level; n++) this.circle(x + (n - this.level / 2) * 9, b.y + 10, 3, accent, true);
        if (!mirage || (i === b.real && time % .5 < .3)) this.circle(x, b.y - 10, 7, '#fff', true);
      });
      b.pods.forEach((hp, i) => { if (hp > 0) this.hull(b.x + (i ? 66 : -66), b.y + 10, HULLS[5], 14, accent); });
      if (!this.open(b)) this.circle(b.x, b.y, 88, '#6d8dff');
      if (this.trick(b) === 6) {
        const t = b.t % 3.2;
        if (t < 2.4) this.line(b.beam, b.y + 30, b.beam, this.h, t > 1.6 ? accent : 'rgba(255,75,75,.35)', t > 1.6 ? 50 : 2);
      }
      c.fillStyle = '#222'; c.fillRect(this.w * .25, 34, this.w * .5, 8);
      c.fillStyle = accent; c.fillRect(this.w * .25, 34, this.w * .5 * Math.max(0, b.hp / b.max), 8);
      c.textAlign = 'center'; c.font = '11px monospace';
      c.fillText(`${LEVELS[ORDER[this.level]][1].toUpperCase()} · ${LEVELS[ORDER[this.level]][4]}`, this.w / 2, 56);
    }
    this.heals.forEach(h => { this.circle(h.x, h.y, 12, '#5dff8f'); c.fillStyle = '#5dff8f'; c.fillRect(h.x - 6, h.y - 2, 12, 4); c.fillRect(h.x - 2, h.y - 6, 4, 12); });

    c.globalCompositeOperation = 'lighter';
    for (const s of this.shots) {
      this.line(s.x, s.y, s.x - s.vx * .04, s.y - s.vy * .04, s.color, s.mine ? 0.1 : s.r);
      this.circle(s.x, s.y, s.r * (s.mine ? 1 + Math.sin(time * 9) * .2 : 1), s.color, true);
      this.circle(s.x, s.y, s.r * .45, '#fff', true);
    }
    for (const s of this.sparks) {
      c.globalAlpha = Math.min(1, s.life * 2.5);
      this.line(s.x, s.y, s.x - s.vx * .05, s.y - s.vy * .05, s.color, 2.5);
    }
    for (const r of this.rings) {
      c.globalAlpha = Math.max(0, 1 - r.r / r.max);
      this.circle(r.x, r.y, r.r, r.color);
    }
    c.globalAlpha = 1;
    if (this.fx.beam > 0) {
      this.line(p.x, p.y - 20, p.x, 0, 'rgba(85,242,255,.5)', 34 + Math.sin(time * 40) * 6);
      this.line(p.x, p.y - 20, p.x, 0, '#fff', 10);
    }
    c.globalCompositeOperation = 'source-over';

    if (p.safe <= 0 || time % .12 < .08) {
      this.line(p.x, p.y + 12, p.x, p.y + 26 + Math.random() * 10, '#3ceaff', 5);
      this.hull(p.x, p.y, HULLS[0].map(([ x, y ]) => [ x, -y ]), 19, this.perk('polarity') ? (this.polarity ? '#ff3fd0' : '#ffe14a') : '#55f2ff');
    }
    for (let i = 1; i <= this.perk('wing'); i++) for (const d of [ -30, 30 ]) this.circle(p.x + d * i, p.y, 5, '#55f2ff');
    if (this.focusing) this.circle(p.x, p.y, 4, '#fff', true);
    if (this.perk('polarity')) { c.fillStyle = '#fff'; c.fillRect(p.x - 15, p.y + 40, this.charge * 3, 3); }
    if (this.shield) this.circle(p.x, p.y, 27, '#6d8dff');
    if (this.fx.reflect > 0) this.circle(p.x, p.y, 33, '#fff');
    c.restore();

    if (this.flash) { c.fillStyle = `rgba(255,255,255,${this.flash * .5})`; c.fillRect(0, 0, this.w, this.h); }
    c.textAlign = 'left'; c.font = '12px monospace'; c.fillStyle = '#fff';
    c.fillText(`L${this.level + 1} ${LEVELS[this.level][0]}  ${b ? 'BOSS' : `${this.kills}/${this.goal}`}`, 12, 20);
    for (let i = 0; i < this.maxLives; i++) { c.fillStyle = i < this.lives ? '#ff7138' : '#3a241c'; c.fillRect(12 + i * 24, this.h - 20, 19, 8); }
    const slot = Math.min(48, (this.w - 16) / 9);
    c.textAlign = 'center';
    for (let i = 0; i < this.unlocked; i++) {
      const x = this.w - (this.unlocked - i - .5) * slot - 6;
      const y = this.h - 30;
      const left = this.cooldowns[i];
      this.circle(x, y, slot * .4, '#10202a', true);
      c.fillStyle = '#fff'; c.font = `${slot * .42}px sans-serif`; c.fillText(ICONS[ABILITIES[i].name], x, y + slot * .15);
      if (left) {
        c.fillStyle = 'rgba(0,0,0,.75)';
        c.beginPath(); c.moveTo(x, y); c.arc(x, y, slot * .42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left / ABILITIES[i].cd); c.fill();
        c.fillStyle = '#fff'; c.font = 'bold 13px monospace'; c.fillText(`${Math.ceil(left)}`, x, y + 5);
      } else this.circle(x, y, slot * .42, '#55f2ff');
      c.fillStyle = '#fff'; c.font = '11px monospace'; c.fillText(this.keys[i], x, y - slot * .5);
    }
  }

  private readonly resize = (): void => {
    const canvas = this.canvas.nativeElement;
    const full = document.fullscreenElement === this.stage.nativeElement;
    const ow = canvas.width;
    const oh = canvas.height;
    canvas.width = full ? window.innerWidth : Math.max(300, Math.min(this.stage.nativeElement.clientWidth - 2, 1120));
    canvas.height = full ? window.innerHeight : Math.max(320, Math.min(window.innerHeight * .68, 640));
    const p = this.player;
    if (!p.x) { p.x = p.tx = canvas.width / 2; p.y = p.ty = canvas.height * .8; }
    else { p.x = p.tx = p.x * canvas.width / ow; p.y = p.ty = p.y * canvas.height / oh; }
    this.draw(0);
  };

  private clamp(v: number, min: number, max: number): number { return Math.min(Math.max(v, min), max); }
}
