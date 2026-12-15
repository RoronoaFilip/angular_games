import { Injectable, inject } from '@angular/core';
import { Move } from '../models/move';
import { Store } from '@ngrx/store';
import { incrementScore, win } from '../../shared/state/shared-actions';

@Injectable({
  providedIn: 'root',
})
export class NumbersService {
  numbers: number[][] = [];

  store = inject(Store);

  setNumbers(width: number, height: number): void {
    let i = 1;
    this.numbers = Array.from(
      { length: height },
      () => Array.from(
        { length: width },
        () => i++
      )
    );

    this.numbers[height - 1][width - 1] = 0;

    this.shuffleNumbers();
  }

  canMoveLeft(x: number, y: number): boolean {
    return y > 0 && this.numbers[x][y - 1] === 0;
  }

  canMoveRight(x: number, y: number): boolean {
    return y + 1 < this.numbers[x].length && this.numbers[x][y + 1] === 0;
  }

  canMoveUp(x: number, y: number): boolean {
    return x > 0 && this.numbers[x - 1][y] === 0;
  }

  canMoveDown(x: number, y: number): boolean {
    return x + 1 < this.numbers.length && this.numbers[x + 1][y] === 0;
  }

  move(x: number, y: number, move: Move) {
    const isLegalMove = move === 'LEFT' ? this.canMoveLeft(x, y)
      : move === 'RIGHT' ? this.canMoveRight(x, y)
        : move === 'UP' ? this.canMoveUp(x, y)
          : this.canMoveDown(x, y);

    if (!isLegalMove) return;

    switch (move) {
      case 'LEFT':
        this.swap(x, y, x, y - 1);
        break;
      case 'RIGHT':
        this.swap(x, y, x, y + 1);
        break;
      case 'UP':
        this.swap(x, y, x - 1, y);
        break;
      case 'DOWN':
        this.swap(x, y, x + 1, y);
        break;
    }

    this.store.dispatch(incrementScore({ incrementValue: 1 }));

    if (this.isSolved()) {
      this.store.dispatch(win());
    }
  }

  isSolved(): boolean {
    let i = 1;
    for (let x = 0; x < this.numbers.length; x++) {
      for (let y = 0; y < this.numbers[x].length; y++) {
        if (this.numbers[x][y] !== i && i !== this.numbers.length * this.numbers[x].length) {
          return false;
        }
        i++;
      }
    }

    return true;
  }

  private swap(x: number, y: number, x1: number, y1: number): void {
    [ this.numbers[x][y], this.numbers[x1][y1] ] = [ this.numbers[x1][y1], this.numbers[x][y] ];
  }

  private shuffleNumbers(): void {
    const height = this.numbers.length;
    const width = this.numbers[0]?.length ?? 0;
    if (!height || !width) return;

    // Shuffle by making legal moves from the solved board, so every board is solvable.
    let empty = { x: height - 1, y: width - 1 };
    let previous = '';
    for (let step = 0; step < 120; step++) {
      const options = [
        { x: empty.x - 1, y: empty.y }, { x: empty.x + 1, y: empty.y },
        { x: empty.x, y: empty.y - 1 }, { x: empty.x, y: empty.y + 1 },
      ].filter(({ x, y }) => x >= 0 && x < height && y >= 0 && y < width)
        .filter(({ x, y }) => `${x},${y}` !== previous);
      const target = options[Math.floor(Math.random() * options.length)];
      this.swap(empty.x, empty.y, target.x, target.y);
      previous = `${empty.x},${empty.y}`;
      empty = target;
    }
  }
}
