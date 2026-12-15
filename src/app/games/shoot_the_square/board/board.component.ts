import { AfterViewInit, Component, ElementRef, inject, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Store } from '@ngrx/store';
import { Observable, Subscription } from 'rxjs';
import { MenuComponent } from '../../shared/components/menu/menu.component';
import { KeyClickService } from '../../shared/services/key-click.service';
import { gameOver, incrementScore, resetScore } from '../../shared/state/shared-actions';
import { isGameOver, isPaused, score } from '../../shared/state/shared-selectors';

type ContactKind = 'asteroid' | 'fighter';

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

  isPaused$!: Observable<boolean>;
  isGameOver$!: Observable<boolean>;
  scoreValue = 0;
  lives = 3;
  kills = 0;

  private readonly subscriptions: Subscription[] = [];
  private readonly resizeHandler = () => this.resizeCanvas();
  private readonly player = { x: 0, y: 0, targetX: 0, targetY: 0, radius: 16, invulnerable: 0 };
  private contacts: SpaceContact[] = [];
  private shots: Shot[] = [];
  private particles: Particle[] = [];
  private stars: Star[] = [];
  private frameId = 0;
  private lastFrameTime = 0;
  private spawnTimer = 0.6;
  private firingTimer = 0;
  private isFiring = false;
  private isPaused = false;
  private gameHasEnded = false;
  private hasSizedCanvas = false;

  get wave(): number {
    return Math.floor(this.kills / 8) + 1;
  }

  ngOnInit(): void {
    this.ctx = this.canvas.nativeElement.getContext('2d')!;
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
      this.isFiring = true;
    }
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

    this.stars.forEach(star => {
      star.y += star.speed * delta;
      if (star.y > height) star.y = 0;
    });

    this.firingTimer -= delta;
    if (this.isFiring && this.firingTimer <= 0) {
      this.firePlayerShot();
      this.firingTimer = 0.16;
    }

    this.spawnTimer -= delta;
    if (this.spawnTimer <= 0) {
      this.spawnContact();
      this.spawnTimer = Math.max(0.28, 1.05 - this.wave * 0.07) + Math.random() * 0.42;
    }

    this.updateContacts(delta, width, height);
    this.updateShots(delta, width, height);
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
      health: kind === 'asteroid' && radius > 19 ? 2 : 1,
      fireTimer: 0.8 + Math.random() * 1.2,
      shape: Array.from({ length: 9 }, () => 0.76 + Math.random() * 0.3),
    });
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

      const contactIndex = this.contacts.findIndex(contact =>
        this.distance(shot.x, shot.y, contact.x, contact.y) < shot.radius + contact.radius * 0.82);
      if (contactIndex >= 0) {
        const contact = this.contacts[contactIndex];
        this.shots.splice(index, 1);
        contact.health -= 1;
        this.createBurst(shot.x, shot.y, contact.kind === 'fighter' ? '#ff3f9f' : '#ffae57', 3);
        if (contact.health <= 0) {
          this.contacts.splice(contactIndex, 1);
          this.createBurst(contact.x, contact.y, contact.kind === 'fighter' ? '#ff3f9f' : '#ffae57', 14);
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

  private firePlayerShot(): void {
    this.shots.push({ x: this.player.x - 6, y: this.player.y - 13, vx: -14, vy: -590, radius: 3, hostile: false });
    this.shots.push({ x: this.player.x + 6, y: this.player.y - 13, vx: 14, vy: -590, radius: 3, hostile: false });
  }

  private fireHostileShot(contact: SpaceContact): void {
    const dx = this.player.x - contact.x;
    const dy = this.player.y - contact.y;
    const length = Math.hypot(dx, dy) || 1;
    const speed = 205 + this.wave * 8;
    this.shots.push({ x: contact.x, y: contact.y + contact.radius, vx: dx / length * speed, vy: dy / length * speed, radius: 4, hostile: true });
  }

  private damagePlayer(): void {
    if (this.player.invulnerable > 0 || this.gameHasEnded) return;
    this.player.invulnerable = 1.05;
    const remainingLives = Math.max(0, this.lives - 1);
    this.createBurst(this.player.x, this.player.y, '#ff7138', 12);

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

    ctx.restore();
  }

  private drawShot(shot: Shot): void {
    const ctx = this.ctx;
    const color = shot.hostile ? '#ff7138' : '#55f2ff';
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
    ctx.restore();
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
