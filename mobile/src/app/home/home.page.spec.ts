import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Preferences } from '@capacitor/preferences';
import { ChatService } from '../services/chat.service';

import { HomePage } from './home.page';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [HomePage],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [
        IonicModule.forRoot(),
        TranslocoTestingModule.forRoot({langs: {en: {settings: {title: 'Settings'}, home: {conversation: 'Chat'}}}}),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('restores the saved role on startup', async () => {
    await Preferences.set({key: 'robotRole', value: 'teacher'});
    try {
      const setRole = spyOn(TestBed.inject(ChatService), 'setRole').and.callThrough();
      await component.ngOnInit();
      expect(setRole).toHaveBeenCalledWith(jasmine.objectContaining({role: 'teacher'}));
    } finally {
      await Preferences.remove({key: 'robotRole'});
    }
  });
});
