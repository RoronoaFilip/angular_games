import { Directive, HostListener, inject, ViewContainerRef } from '@angular/core';
import { PuzzleCellComponent } from '../components/puzzle-cell/puzzle-cell.component';
import { NumbersService } from '../services/numbers.service';

@Directive({
  selector: '[appCellMove]',
  standalone: true,
})
export class CellMoveDirective {

  appPuzzleCell!: PuzzleCellComponent;
  numbersService = inject(NumbersService);

  constructor(private viewContainerRef: ViewContainerRef) {
    this.appPuzzleCell = this.viewContainerRef.injector.get(PuzzleCellComponent);
  }

  @HostListener('click') moveByTap(): void {
    const { x, y } = this.appPuzzleCell;
    if (this.numbersService.canMoveLeft(x, y)) this.numbersService.move(x, y, 'LEFT');
    else if (this.numbersService.canMoveRight(x, y)) this.numbersService.move(x, y, 'RIGHT');
    else if (this.numbersService.canMoveUp(x, y)) this.numbersService.move(x, y, 'UP');
    else if (this.numbersService.canMoveDown(x, y)) this.numbersService.move(x, y, 'DOWN');
  }

  @HostListener('swipeleft') moveLeft(): void {
    const x = this.appPuzzleCell.x;
    const y = this.appPuzzleCell.y;

    if (this.numbersService.canMoveLeft(x, y)) {
      this.numbersService.move(x, y, 'LEFT');
    }
  }

  @HostListener('swiperight') moveRight(): void {
    const x = this.appPuzzleCell.x;
    const y = this.appPuzzleCell.y;

    if (this.numbersService.canMoveRight(x, y)) {
      this.numbersService.move(x, y, 'RIGHT');
    }
  }

  @HostListener('swipeup') moveUp(): void {
    const x = this.appPuzzleCell.x;
    const y = this.appPuzzleCell.y;

    if (this.numbersService.canMoveUp(x, y)) {
      this.numbersService.move(x, y, 'UP');
    }
  }

  @HostListener('swipedown') moveDown(): void {
    const x = this.appPuzzleCell.x;
    const y = this.appPuzzleCell.y;

    if (this.numbersService.canMoveDown(x, y)) {
      this.numbersService.move(x, y, 'DOWN');
    }
  }
}
