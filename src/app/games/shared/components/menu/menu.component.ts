import { Component, inject, Input, OnDestroy, OnInit } from '@angular/core';
import { AsyncPipe, NgClass } from '@angular/common';
import { Observable, Subscription } from 'rxjs';
import { Store } from '@ngrx/store';
import { isGameOver, isPaused, score } from '../../state/shared-selectors';
import { pause } from '../../state/shared-actions';

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [
    AsyncPipe,
    NgClass,
  ],
  templateUrl: './menu.component.html',
  styleUrl: './menu.component.scss',
})
export class MenuComponent implements OnInit, OnDestroy {
  @Input() isRow = false;

  store = inject(Store);
  isPaused$!: Observable<boolean>;
  isGameOver$!: Observable<boolean>;

  score = 0;
  private scoreSubscription?: Subscription;

  ngOnInit(): void {
    this.isPaused$ = this.store.select(isPaused);
    this.isGameOver$ = this.store.select(isGameOver);
    this.scoreSubscription = this.store.select(score).subscribe(score => {
      this.score = score;
    });
  }

  ngOnDestroy(): void {
    this.scoreSubscription?.unsubscribe();
  }

  restart(): void {
    location.reload();
  }

  backToMenu(): void {
    location.href = '/';
  }

  pause(): void {
    this.store.dispatch(pause());
  }
}
