import { AfterViewInit, Component, ElementRef, inject, Input, NgZone, OnDestroy, ViewChild } from '@angular/core';

/** Small looping demo of one upgrade or ability. */
@Component({
  selector: 'app-preview',
  standalone: true,
  template: '<canvas #c width="120" height="80" style="display:block;margin:6px auto;background:#07090e;border-radius:6px"></canvas>',
})
export class PreviewComponent implements AfterViewInit, OnDestroy {
  @Input() id = '';
  @ViewChild('c') canvas!: ElementRef<HTMLCanvasElement>;
  private readonly zone = inject(NgZone);
  private frame = 0;

  ngAfterViewInit(): void { this.zone.runOutsideAngular(() => this.frame = requestAnimationFrame(this.draw)); }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); }

  private readonly draw = (time: number): void => {
    const c = this.canvas.nativeElement.getContext('2d')!;
    const id = this.id;
    const u = time / 1600 % 1;
    const dot = (x: number, y: number, color: string, r = 3) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    const ring = (x: number, y: number, color: string, r: number) => { c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); };
    const stream = (x: number, dx = 0, n = 3, color = '#55f2ff', r = 2.5) => {
      for (let k = 0; k < n; k++) { const p = (u + k / n) % 1; dot(x + dx * p, 60 - 52 * p, color, r); }
    };
    c.clearRect(0, 0, 120, 80);
    const flip = u < .5;
    const ship = id === 'polarity' ? (flip ? '#ffe14a' : '#ff3fd0') : '#55f2ff';
    c.globalAlpha = id === 'Phase' ? .35 : 1;
    const sx = id === 'focus' ? 60 + Math.sin(u * 6.3) * 8 : 60;
    c.fillStyle = ship;
    c.beginPath(); c.moveTo(sx, 58); c.lineTo(sx + 9, 74); c.lineTo(sx - 9, 74); c.fill();
    c.globalAlpha = 1;

    if ([ 'Nova', 'Phase', 'EMP', 'Slow Time' ].includes(id)) {
      const fall = id === 'EMP' ? .4 : id === 'Slow Time' ? u * .35 + .2 : u;
      for (let k = 0; k < 5; k++) {
        const y = 8 + fall * 70 + k % 2 * 8;
        if (id !== 'Nova' || Math.hypot(20 + k * 20 - 60, y - 66) > u * 110) dot(20 + k * 20, y, '#ff7138');
      }
      if (id === 'Nova') ring(60, 66, '#fff', u * 110);
      if (id === 'EMP') ring(60, 35, '#6d8dff', 20 + u * 15);
    } else if (id === 'spread') [ -35, 0, 35 ].forEach(dx => stream(60, dx));
    else if (id === 'rapid') stream(60, 0, 9);
    else if (id === 'Overdrive') [ 52, 68 ].forEach(x => stream(x, 0, 8, '#ffd23f'));
    else if (id === 'damage') stream(60, 0, 3, '#55f2ff', 5);
    else if (id === 'pierce') { ring(60, 36, '#ff3f9f', 7); ring(60, 16, '#ff3f9f', 7); stream(60); }
    else if (id === 'homing' || id === 'Missiles') {
      ring(100, 14, '#ff3f9f', 7);
      for (const k of id === 'homing' ? [ 0 ] : [ -2, -1, 0, 1, 2 ]) dot(60 + k * 25 * u + 40 * u * u, 60 - 46 * u, '#ffd23f');
    } else if (id === 'blast') {
      [ 40, 60, 80 ].forEach(x => ring(x, 18, '#ff3f9f', 6));
      if (u < .5) dot(60, 60 - 84 * u, '#55f2ff'); else ring(60, 18, '#ffae57', (u - .5) * 70);
    } else if (id === 'wing') [ 30, 60, 90 ].forEach(x => { dot(x, 66, '#55f2ff', x === 60 ? 0 : 4); stream(x); });
    else if (id === 'shield') { ring(60, 66, '#6d8dff', 17); if (u < .7) dot(60, 5 + u * 62, '#ff7138'); else ring(60, 48, '#fff', (u - .7) * 40); }
    else if (id === 'hull' || id === 'Repair') {
      for (let k = 0; k < 4; k++) { c.fillStyle = k < 3 || u > .5 ? '#ff7138' : '#3a241c'; c.fillRect(30 + k * 16, 30, 12, 7); }
      c.fillStyle = '#5dff8f'; c.font = '16px monospace'; c.fillText('+', 55, 58 - u * 20);
    } else if (id === 'focus') { stream(sx); dot(sx, 68, '#fff', 2.5); }
    else if (id === 'graze') { dot(75, u * 80, '#ff7138'); if (u > .7) ring(72, 64, '#fff', (u - .7) * 35); }
    else if (id === 'polarity') { if (u % .5 < .4) dot(60, 10 + (u % .5) * 130, ship); }
    else if (id === 'Mega Beam') { c.fillStyle = '#55f2ff'; c.fillRect(52, 0, 16, 58); c.fillStyle = '#fff'; c.fillRect(57, 0, 6, 58); }
    else if (id === 'Reflect') { ring(60, 66, '#fff', 18); dot(60, u < .5 ? u * 96 : 96 - u * 96, u < .5 ? '#ff7138' : '#55f2ff', 4); }
    this.frame = requestAnimationFrame(this.draw);
  };
}
