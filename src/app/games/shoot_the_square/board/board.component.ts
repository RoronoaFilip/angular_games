import { AfterViewInit, Component, ElementRef, inject, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Store } from '@ngrx/store';
import { Observable, Subscription } from 'rxjs';
import { MenuComponent } from '../../shared/components/menu/menu.component';
import { KeyClickService } from '../../shared/services/key-click.service';
import { SpaceAudioService } from '../services/space-audio.service';
import { gameOver, incrementScore, resetScore } from '../../shared/state/shared-actions';
import { isGameOver, isPaused, score } from '../../shared/state/shared-selectors';

type ContactKind = 'asteroid' | 'fighter';
type PowerUpKind = 'spread' | 'rapid' | 'shield' | 'repair';

interface SpaceContact {
  x: number;
  y: number;
  radius: number;
  kind: ContactKind;
  vx: number;
  vy: number;
  rotation: number;
  spin: number;
  health: number;
  fireTimer: number;
  shape: number[];
}

interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hostile: boolean;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Star {
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
}

interface PowerUp {
  x: number;
  y: number;
  kind: PowerUpKind;
  radius: number;
  vy: number;
  rotation: number;
  life: number;
}

interface Boss {
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  fireTimer: number;
  movementPhase: number;
}

@Component({
  selector: 'app-board',
  standalone: true,
  imports: [ AsyncPipe, MenuComponent ],
  templateUrl: './board.component.html',
  styleUrl: './board.component.scss',
})
export class BoardComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;

  readonly hullSegments = [ 1, 2, 3 ];
  ctx!: CanvasRenderingContext2D;
  store = inject(Store);
  zone = inject(NgZone);
  keyClickService = inject(KeyClickService);
  audio = inject(SpaceAudioService);

  isPaused$!: Observable<boolean>;
  isGameOver$!: Observable<boolean>;
  scoreValue = 0;
  lives = 3;
  kills = 0;
  soundEnabled = true;
  weaponMode: 'standard' | 'spread' | 'rapid' = 'standard';
  shieldActive = false;
  boss: Boss | null = null;

  private readonly subscriptions: Subscription[] = [];
  private readonly resizeHandler = () => this.resizeCanvas();
  private readonly player = { x: 0, y: 0, targetX: 0, targetY: 0, radius: 16, invulnerable: 0 };
  private contacts: SpaceContact[] = [];
  private shots: Shot[] = [];
  private powerUps: PowerUp[] = [];
  private particles: Particle[] = [];
  private stars: Star[] = [];
  private frameId = 0;
  private lastFrameTime = 0;
  private spawnTimer = 0.6;
  private firingTimer = 0;
  private weaponTimer = 0;
  private shieldTimer = 0;
  private bossSpawnWave = 0;
  private isFiring = false;
  private isPaused = false;
  private gameHasEnded = false;
  private hasSizedCanvas = false;

  get wave(): number {
    return Math.floor(this.kills / 8) + 1;
  }

  get weaponLabel(): string {
    return this.weaponMode === 'spread' ? 'SPREAD SHOT'
      : this.weaponMode === 'rapid' ? 'RAPID FIRE' : 'TWIN LASER';
  }

  ngOnInit(): void {
    this.ctx = this.canvas.nativeElement.getContext('2d')!;
    this.soundEnabled = this.audio.enabled;
    this.store.dispatch(resetScore());
    this.isPaused$ = this.store.select(isPaused);
    this.isGameOver$ = this.store.select(isGameOver);

    this.subscriptions.push(
      this.store.select(score).subscribe(value => this.scoreValue = value),
      this.isPaused$.subscribe(paused => {
        this.isPaused = paused;
        if (paused) {
          this.isFiring = false;
          this.stopLoop();
        } else {
          this.startLoop();
        }
      }),
      this.isGameOver$.subscribe(gameOver => {
        this.gameHasEnded = gameOver;
        if (gameOver) {
          this.isFiring = false;
          this.stopLoop();
        } else {
          this.startLoop();
        }
      }),
      this.keyClickService.keyPress$.subscribe(),
    );

    window.addEventListener('resize', this.resizeHandler);
  }

  ngAfterViewInit(): void {
    this.resizeCanvas();
  }

  ngOnDestroy(): void {
    this.stopLoop();
    window.removeEventListener('resize', this.resizeHandler);
    this.subscriptions.forEach(subscription => subscription.unsubscribe());
  }

  movePlane(event: PointerEvent): void {
    const canvas = this.canvas.nativeElement;
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * canvas.width / bounds.width;
    const y = (event.clientY - bounds.top) * canvas.height / bounds.height;
    this.player.targetX = this.clamp(x, this.player.radius + 6, canvas.width - this.player.radius - 6);
    this.player.targetY = this.clamp(y, this.player.radius + 6, canvas.height - this.player.radius - 6);
  }

  startFiring(event: PointerEvent): void {
    event.preventDefault();
    this.audio.prime();
    this.movePlane(event);
    this.isFiring = true;
    this.canvas.nativeElement.focus({ preventScroll: true });
    this.canvas.nativeElement.setPointerCapture?.(event.pointerId);
  }

  stopFiring(): void {
    this.isFiring = false;
  }

  onCanvasKeyDown(event: KeyboardEvent): void {
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      this.audio.prime();
      this.isFiring = true;
    }
  }

  toggleSound(): void {
    this.soundEnabled = this.audio.toggle();
  }

  onCanvasKeyUp(event: KeyboardEvent): void {
    if (event.code === 'Space' || event.key === 'Enter') {
      this.isFiring = false;
    }
  }

  private startLoop(): void {
    if (this.frameId || this.isPaused || this.gameHasEnded) return;
    this.lastFrameTime = 0;
    this.zone.runOutsideAngular(() => {
      this.frameId = requestAnimationFrame(this.tick);
    });
  }

  private stopLoop(): void {
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.lastFrameTime = 0;
  }

  private readonly tick = (timestamp: number): void => {
    this.frameId = 0;
    if (this.isPaused || this.gameHasEnded) return;

    const delta = this.lastFrameTime ? Math.min((timestamp - this.lastFrameTime) / 1000, 0.04) : 0.016;
    this.lastFrameTime = timestamp;
    this.update(delta);
    this.drawScene();

    if (!this.isPaused && !this.gameHasEnded) {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private update(delta: number): void {
    const canvas = this.canvas.nativeElement;
    const width = canvas.width;
    const height = canvas.height;
    const follow = 1 - Math.exp(-13 * delta);

    this.player.x += (this.player.targetX - this.player.x) * follow;
    this.player.y += (this.player.targetY - this.player.y) * follow;
    this.player.invulnerable = Math.max(0, this.player.invulnerable - delta);
    this.weaponTimer = Math.max(0, this.weaponTimer - delta);
    this.shieldTimer = Math.max(0, this.shieldTimer - delta);
    if (this.weaponTimer === 0 && this.weaponMode !== 'standard') {
      this.zone.run(() => this.weaponMode = 'standard');
    }
    if (this.shieldTimer === 0 && this.shieldActive) {
      this.zone.run(() => this.shieldActive = false);
    }

    this.stars.forEach(star => {
      star.y += star.speed * delta;
      if (star.y > height) star.y = 0;
    });

    this.firingTimer -= delta;
    if (this.isFiring && this.firingTimer <= 0) {
      this.firePlayerShot();
      this.firingTimer = this.weaponMode === 'rapid' ? 0.075 : 0.16;
    }

    this.spawnTimer -= delta;
    if (!this.boss && this.wave >= 3 && this.wave % 3 === 0 && this.bossSpawnWave !== this.wave) {
      this.spawnBoss();
    }
    if (this.spawnTimer <= 0) {
      this.spawnContact();
      this.spawnTimer = Math.max(0.28, 1.05 - this.wave * 0.07) + Math.random() * 0.42;
    }

    this.updateContacts(delta, width, height);
    this.updateBoss(delta, width);
    this.updateShots(delta, width, height);
    this.updatePowerUps(delta, height);
    this.updateParticles(delta);
  }

  private spawnContact(): void {
    const canvas = this.canvas.nativeElement;
    const kind: ContactKind = Math.random() < 0.62 ? 'asteroid' : 'fighter';
    const radius = kind === 'asteroid' ? 13 + Math.random() * 10 : 17;
    const speed = 85 + this.wave * 12 + Math.random() * 46;

    this.contacts.push({
      x: radius + Math.random() * Math.max(1, canvas.width - radius * 2),
      y: -radius,
      radius,
      kind,
      vx: kind === 'fighter' ? (Math.random() < 0.5 ? -1 : 1) * (36 + Math.random() * 34) : (Math.random() - 0.5) * 32,
      vy: speed,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.8,
      health: kind === 'asteroid' && radius > 19 ? 2 : kind === 'fighter' && this.wave >= 4 ? 2 : 1,
      fireTimer: 0.8 + Math.random() * 1.2,
      shape: Array.from({ length: 9 }, () => 0.76 + Math.random() * 0.3),
    });
  }

  private spawnBoss(): void {
    this.bossSpawnWave = this.wave;
    const maxHealth = 28 + this.wave * 5;
    this.boss = { x: this.canvas.nativeElement.width / 2, y: 82, health: maxHealth, maxHealth, fireTimer: .8, movementPhase: 0 };
    this.createBurst(this.boss.x, this.boss.y, '#ff3f9f', 24);
    this.audio.play('boss');
  }

  private updateBoss(delta: number, width: number): void {
    if (!this.boss) return;
    this.boss.movementPhase += delta;
    this.boss.x = width / 2 + Math.sin(this.boss.movementPhase * .58) * Math.max(0, width * .32 - 40);
    this.boss.y = 82 + Math.sin(this.boss.movementPhase * 1.4) * 13;
    this.boss.fireTimer -= delta;
    if (this.boss.fireTimer <= 0) {
      this.fireBossVolley(this.boss);
      this.boss.fireTimer = Math.max(.58, 1.25 - this.wave * .055);
    }
  }

  private fireBossVolley(boss: Boss): void {
    const speed = 190 + this.wave * 13;
    const angles = this.wave >= 6 ? [ -.5, -.25, 0, .25, .5 ] : [ -.38, 0, .38 ];
    angles.forEach(angle => this.shots.push({
      x: boss.x + Math.sin(angle) * 34,
      y: boss.y + 30,
      vx: Math.sin(angle) * speed,
      vy: Math.cos(angle) * speed,
      radius: 5,
      hostile: true,
      color: '#ff3f9f',
    }));
  }

  private destroyBoss(): void {
    if (!this.boss) return;
    const { x, y } = this.boss;
    this.boss = null;
    this.createBurst(x, y, '#ff3f9f', 52);
    this.audio.play('bossDown');
    this.powerUps.push({ x, y, kind: Math.random() < .5 ? 'spread' : 'shield', radius: 13, vy: 76, rotation: 0, life: 12 });
    this.zone.run(() => {
      this.kills += 1;
      this.store.dispatch(incrementScore({ incrementValue: 250 }));
    });
  }

  private maybeDropPowerUp(x: number, y: number, source: ContactKind): void {
    if (Math.random() > (source === 'fighter' ? .3 : .14)) return;
    const choices: PowerUpKind[] = this.lives < 3
      ? [ 'spread', 'rapid', 'shield', 'repair' ]
      : [ 'spread', 'rapid', 'shield' ];
    const kind = choices[Math.floor(Math.random() * choices.length)];
    this.powerUps.push({ x, y, kind, radius: 12, vy: 70 + this.wave * 4, rotation: 0, life: 9 });
  }

  private splitAsteroid(contact: SpaceContact): void {
    for (const direction of [ -1, 1 ]) {
      this.contacts.push({
        x: contact.x + direction * 11,
        y: contact.y,
        radius: 9,
        kind: 'asteroid',
        vx: direction * (74 + Math.random() * 32),
        vy: contact.vy * 1.12,
        rotation: contact.rotation,
        spin: direction * 2.2,
        health: 1,
        fireTimer: 99,
        shape: Array.from({ length: 8 }, () => .78 + Math.random() * .28),
      });
    }
  }

  private updateContacts(delta: number, width: number, height: number): void {
    for (let index = this.contacts.length - 1; index >= 0; index--) {
      const contact = this.contacts[index];
      contact.x += contact.vx * delta;
      contact.y += contact.vy * delta;
      contact.rotation += contact.spin * delta;

      if (contact.kind === 'fighter') {
        if (contact.x < contact.radius || contact.x > width - contact.radius) contact.vx *= -1;
        contact.fireTimer -= delta;
        if (contact.fireTimer <= 0 && contact.y > 0) {
          this.fireHostileShot(contact);
          contact.fireTimer = Math.max(0.55, 1.55 - this.wave * 0.08) + Math.random() * 0.6;
        }
      }

      if (contact.y > height + contact.radius * 2) {
        this.contacts.splice(index, 1);
        continue;
      }

      if (this.distance(contact.x, contact.y, this.player.x, this.player.y) < contact.radius + this.player.radius * 0.72) {
        this.contacts.splice(index, 1);
        this.createBurst(contact.x, contact.y, contact.kind === 'fighter' ? '#ff3f9f' : '#ffae57', 12);
        this.damagePlayer();
      }
    }

    if (this.boss && this.distance(this.boss.x, this.boss.y, this.player.x, this.player.y) < 52) {
      this.damagePlayer();
    }
  }

  private updateShots(delta: number, width: number, height: number): void {
    for (let index = this.shots.length - 1; index >= 0; index--) {
      const shot = this.shots[index];
      shot.x += shot.vx * delta;
      shot.y += shot.vy * delta;

      if (shot.y < -12 || shot.y > height + 12 || shot.x < -12 || shot.x > width + 12) {
        this.shots.splice(index, 1);
        continue;
      }

      if (shot.hostile) {
        if (this.player.invulnerable <= 0 && this.distance(shot.x, shot.y, this.player.x, this.player.y) < shot.radius + this.player.radius * 0.72) {
          this.shots.splice(index, 1);
          this.damagePlayer();
        }
        continue;
      }

      if (this.boss && this.distance(shot.x, shot.y, this.boss.x, this.boss.y) < 48) {
        this.shots.splice(index, 1);
        this.boss.health -= 1;
        this.createBurst(shot.x, shot.y, '#ff63b1', 3);
        this.audio.play('hit');
        if (this.boss.health <= 0) this.destroyBoss();
        continue;
      }

      const contactIndex = this.contacts.findIndex(contact =>
        this.distance(shot.x, shot.y, contact.x, contact.y) < shot.radius + contact.radius * 0.82);
      if (contactIndex >= 0) {
        const contact = this.contacts[contactIndex];
        this.shots.splice(index, 1);
        contact.health -= 1;
        this.createBurst(shot.x, shot.y, contact.kind === 'fighter' ? '#ff3f9f' : '#ffae57', 3);
        this.audio.play('hit');
        if (contact.health <= 0) {
          this.contacts.splice(contactIndex, 1);
          this.createBurst(contact.x, contact.y, contact.kind === 'fighter' ? '#ff3f9f' : '#ffae57', 14);
          this.maybeDropPowerUp(contact.x, contact.y, contact.kind);
          if (contact.kind === 'asteroid' && contact.radius > 20) this.splitAsteroid(contact);
          this.zone.run(() => {
            this.kills += 1;
            this.store.dispatch(incrementScore({ incrementValue: contact.kind === 'fighter' ? 25 : 10 }));
          });
        }
      }
    }
  }

  private updateParticles(delta: number): void {
    for (let index = this.particles.length - 1; index >= 0; index--) {
      const particle = this.particles[index];
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.life -= delta;
      if (particle.life <= 0) this.particles.splice(index, 1);
    }
  }

  private updatePowerUps(delta: number, height: number): void {
    for (let index = this.powerUps.length - 1; index >= 0; index--) {
      const powerUp = this.powerUps[index];
      powerUp.y += powerUp.vy * delta;
      powerUp.rotation += delta * 1.8;
      powerUp.life -= delta;
      if (powerUp.y > height + powerUp.radius || powerUp.life <= 0) {
        this.powerUps.splice(index, 1);
        continue;
      }
      if (this.distance(powerUp.x, powerUp.y, this.player.x, this.player.y) < powerUp.radius + this.player.radius) {
        this.powerUps.splice(index, 1);
        this.applyPowerUp(powerUp.kind);
      }
    }
  }

  private applyPowerUp(kind: PowerUpKind): void {
    const color = this.powerUpColor(kind);
    this.createBurst(this.player.x, this.player.y, color, 18);
    this.audio.play('pickup');
    this.zone.run(() => {
      if (kind === 'spread' || kind === 'rapid') {
        this.weaponMode = kind;
        this.weaponTimer = kind === 'rapid' ? 8 : 10;
      } else if (kind === 'shield') {
        this.shieldTimer = 7;
        this.shieldActive = true;
      } else {
        this.lives = Math.min(3, this.lives + 1);
      }
    });
  }

  private firePlayerShot(): void {
    const color = this.weaponMode === 'rapid' ? '#c7ff38' : '#55f2ff';
    if (this.weaponMode === 'spread') {
      for (const [ vx, vy ] of [ [ -165, -560 ], [ 0, -610 ], [ 165, -560 ] ]) {
        this.shots.push({ x: this.player.x, y: this.player.y - 13, vx, vy, radius: 3, hostile: false, color });
      }
    } else {
      this.shots.push({ x: this.player.x - 6, y: this.player.y - 13, vx: -14, vy: -590, radius: 3, hostile: false, color });
      this.shots.push({ x: this.player.x + 6, y: this.player.y - 13, vx: 14, vy: -590, radius: 3, hostile: false, color });
    }
    this.audio.play('fire');
  }

  private fireHostileShot(contact: SpaceContact): void {
    const dx = this.player.x - contact.x;
    const dy = this.player.y - contact.y;
    const length = Math.hypot(dx, dy) || 1;
    const speed = 205 + this.wave * 8;
    this.shots.push({ x: contact.x, y: contact.y + contact.radius, vx: dx / length * speed, vy: dy / length * speed, radius: 4, hostile: true, color: '#ff7138' });
  }

  private damagePlayer(): void {
    if (this.player.invulnerable > 0 || this.gameHasEnded) return;
    if (this.shieldTimer > 0) {
      this.shieldTimer = 0;
      this.player.invulnerable = .78;
      this.createBurst(this.player.x, this.player.y, '#55f2ff', 18);
      this.audio.play('hit');
      this.zone.run(() => this.shieldActive = false);
      return;
    }
    this.player.invulnerable = 1.05;
    const remainingLives = Math.max(0, this.lives - 1);
    this.createBurst(this.player.x, this.player.y, '#ff7138', 12);
    this.audio.play('damage');

    this.zone.run(() => {
      this.lives = remainingLives;
      if (remainingLives === 0) this.store.dispatch(gameOver());
    });
    if (remainingLives === 0) {
      this.isFiring = false;
    }
  }

  private createBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 24 + Math.random() * 150;
      const life = 0.22 + Math.random() * 0.4;
      this.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life, maxLife: life, size: 1.5 + Math.random() * 2.8, color });
    }
  }

  private drawScene(): void {
    const canvas = this.canvas.nativeElement;
    const ctx = this.ctx;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255,113,56,.055)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (let y = 0; y < height; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    this.stars.forEach(star => {
      ctx.globalAlpha = star.alpha;
      ctx.fillStyle = '#d7efff';
      ctx.fillRect(star.x, star.y, star.size, star.size);
    });
    ctx.globalAlpha = 1;

    this.contacts.forEach(contact => this.drawContact(contact));
    this.powerUps.forEach(powerUp => this.drawPowerUp(powerUp));
    if (this.boss) this.drawBoss(this.boss);
    this.shots.forEach(shot => this.drawShot(shot));
    this.particles.forEach(particle => this.drawParticle(particle));
    this.drawPlayer();
  }

  private drawContact(contact: SpaceContact): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(contact.x, contact.y);
    ctx.rotate(contact.rotation);
    ctx.shadowBlur = 17;

    if (contact.kind === 'asteroid') {
      ctx.shadowColor = '#ff9b50';
      ctx.beginPath();
      contact.shape.forEach((scale, index) => {
        const angle = index / contact.shape.length * Math.PI * 2;
        const x = Math.cos(angle) * contact.radius * scale;
        const y = Math.sin(angle) * contact.radius * scale;
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = '#30201c';
      ctx.fill();
      ctx.strokeStyle = '#ff9b50';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,155,80,.34)';
      ctx.beginPath(); ctx.arc(-contact.radius * .25, -contact.radius * .1, contact.radius * .19, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(contact.radius * .32, contact.radius * .25, contact.radius * .1, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.shadowColor = '#ff3f9f';
      ctx.beginPath();
      ctx.moveTo(0, contact.radius);
      ctx.lineTo(-contact.radius * .42, contact.radius * .28);
      ctx.lineTo(-contact.radius, contact.radius * .7);
      ctx.lineTo(-contact.radius * .68, -contact.radius * .38);
      ctx.lineTo(0, -contact.radius);
      ctx.lineTo(contact.radius * .68, -contact.radius * .38);
      ctx.lineTo(contact.radius, contact.radius * .7);
      ctx.lineTo(contact.radius * .42, contact.radius * .28);
      ctx.closePath();
      ctx.fillStyle = '#321429';
      ctx.fill();
      ctx.strokeStyle = '#ff3f9f';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffb2de';
      ctx.fillRect(-2, -contact.radius * .38, 4, 8);
    }

    if (contact.kind === 'fighter' && contact.health > 1) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ff3f9f';
      for (let point = 0; point < contact.health; point++) {
        ctx.fillRect(-contact.health * 3 + point * 7, contact.radius + 3, 5, 2);
      }
    }

    ctx.restore();
  }

  private drawBoss(boss: Boss): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.shadowColor = '#ff3f9f';
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.moveTo(0, 40);
    ctx.lineTo(-27, 24);
    ctx.lineTo(-56, 35);
    ctx.lineTo(-47, 5);
    ctx.lineTo(-70, -18);
    ctx.lineTo(-34, -9);
    ctx.lineTo(-23, -31);
    ctx.lineTo(0, -39);
    ctx.lineTo(23, -31);
    ctx.lineTo(34, -9);
    ctx.lineTo(70, -18);
    ctx.lineTo(47, 5);
    ctx.lineTo(56, 35);
    ctx.lineTo(27, 24);
    ctx.closePath();
    const armor = ctx.createLinearGradient(-68, 0, 68, 0);
    armor.addColorStop(0, '#4b1639');
    armor.addColorStop(.5, '#a52168');
    armor.addColorStop(1, '#4b1639');
    ctx.fillStyle = armor;
    ctx.strokeStyle = '#ff69bb';
    ctx.lineWidth = 2;
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 13;
    ctx.fillStyle = '#ffe1f2';
    ctx.fillRect(-3, -17, 6, 23);
    ctx.fillStyle = '#ff7138';
    ctx.fillRect(-48, 8, 8, 4);
    ctx.fillRect(40, 8, 8, 4);
    ctx.restore();

    const barWidth = 150;
    const left = boss.x - barWidth / 2;
    const top = boss.y + 48;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.7)';
    ctx.fillRect(left, top, barWidth, 7);
    ctx.fillStyle = '#ff3f9f';
    ctx.shadowColor = '#ff3f9f';
    ctx.shadowBlur = 10;
    ctx.fillRect(left, top, barWidth * (boss.health / boss.maxHealth), 7);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffe1f2';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('COMMAND SHIP', boss.x, top - 5);
    ctx.restore();
  }

  private drawPowerUp(powerUp: PowerUp): void {
    const ctx = this.ctx;
    const color = this.powerUpColor(powerUp.kind);
    ctx.save();
    ctx.translate(powerUp.x, powerUp.y);
    ctx.rotate(powerUp.rotation);
    ctx.shadowColor = color;
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.moveTo(0, -powerUp.radius);
    ctx.lineTo(powerUp.radius, 0);
    ctx.lineTo(0, powerUp.radius);
    ctx.lineTo(-powerUp.radius, 0);
    ctx.closePath();
    ctx.fillStyle = '#11131a';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.rotate(-powerUp.rotation);
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.powerUpGlyph(powerUp.kind), 0, 1);
    ctx.restore();
  }

  private drawShot(shot: Shot): void {
    const ctx = this.ctx;
    const color = shot.color;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 13;
    ctx.lineWidth = shot.hostile ? 3 : 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shot.x, shot.y);
    ctx.lineTo(shot.x - shot.vx * .035, shot.y - shot.vy * .035);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(shot.x, shot.y, shot.radius, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawParticle(particle: Particle): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    ctx.fillStyle = particle.color;
    ctx.shadowColor = particle.color;
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawPlayer(): void {
    if (this.player.invulnerable > 0 && Math.floor(this.player.invulnerable * 16) % 2 === 0) return;
    const ctx = this.ctx;
    const { x, y } = this.player;
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = '#43eaff';
    ctx.shadowBlur = 20;

    const engine = ctx.createLinearGradient(0, 12, 0, 34);
    engine.addColorStop(0, 'rgba(60,234,255,.9)');
    engine.addColorStop(1, 'rgba(60,234,255,0)');
    ctx.fillStyle = engine;
    ctx.beginPath(); ctx.moveTo(-5, 11); ctx.lineTo(0, 35 + Math.random() * 6); ctx.lineTo(5, 11); ctx.closePath(); ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.lineTo(6, -3);
    ctx.lineTo(19, 11);
    ctx.lineTo(8, 8);
    ctx.lineTo(4, 18);
    ctx.lineTo(0, 14);
    ctx.lineTo(-4, 18);
    ctx.lineTo(-8, 8);
    ctx.lineTo(-19, 11);
    ctx.lineTo(-6, -3);
    ctx.closePath();
    const body = ctx.createLinearGradient(-18, 0, 18, 0);
    body.addColorStop(0, '#087e9d');
    body.addColorStop(.5, '#d7fdff');
    body.addColorStop(1, '#087e9d');
    ctx.fillStyle = body;
    ctx.strokeStyle = '#55f2ff';
    ctx.lineWidth = 1.5;
    ctx.fill(); ctx.stroke();

    ctx.shadowBlur = 7;
    ctx.fillStyle = '#5bf3ff';
    ctx.beginPath(); ctx.ellipse(0, -3, 3.2, 7, 0, 0, Math.PI * 2); ctx.fill();
    if (this.shieldTimer > 0) {
      ctx.strokeStyle = 'rgba(85,242,255,.9)';
      ctx.lineWidth = 2;
      ctx.shadowColor = '#55f2ff';
      ctx.shadowBlur = 17;
      ctx.beginPath(); ctx.arc(0, 0, 27 + Math.sin(performance.now() / 170) * 2, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  private powerUpColor(kind: PowerUpKind): string {
    return kind === 'spread' ? '#55f2ff'
      : kind === 'rapid' ? '#c7ff38'
        : kind === 'shield' ? '#6d8dff' : '#ff63b1';
  }

  private powerUpGlyph(kind: PowerUpKind): string {
    return kind === 'spread' ? 'S' : kind === 'rapid' ? 'R' : kind === 'shield' ? 'D' : '+';
  }

  private resizeCanvas(): void {
    const canvas = this.canvas.nativeElement;
    const oldWidth = canvas.width;
    const oldHeight = canvas.height;
    const width = Math.max(300, Math.min(window.innerWidth - 28, 1120));
    const height = window.innerWidth <= 600
      ? Math.max(260, Math.min(window.innerHeight * 0.58, 480))
      : Math.max(320, Math.min(window.innerHeight * 0.68, 640));

    if (this.hasSizedCanvas) {
      this.player.x *= width / oldWidth;
      this.player.targetX *= width / oldWidth;
      this.player.y *= height / oldHeight;
      this.player.targetY *= height / oldHeight;
    } else {
      this.player.x = this.player.targetX = width / 2;
      this.player.y = this.player.targetY = height * .78;
      this.hasSizedCanvas = true;
    }

    canvas.width = width;
    canvas.height = height;
    this.player.x = this.clamp(this.player.x, 25, width - 25);
    this.player.targetX = this.clamp(this.player.targetX, 25, width - 25);
    this.player.y = this.clamp(this.player.y, 25, height - 25);
    this.player.targetY = this.clamp(this.player.targetY, 25, height - 25);
    this.stars = Array.from({ length: Math.floor(width * height / 8500) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      size: .7 + Math.random() * 1.5,
      speed: 15 + Math.random() * 42,
      alpha: .25 + Math.random() * .65,
    }));
    this.drawScene();
  }

  private distance(x1: number, y1: number, x2: number, y2: number): number {
    return Math.hypot(x1 - x2, y1 - y2);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }
}
