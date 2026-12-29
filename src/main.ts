import Phaser from 'phaser';
import './style.css';
import { createGameConfig } from './core/config';
import { GravityFlipScene } from './game/GravityFlipScene';

const config = createGameConfig([GravityFlipScene]);
new Phaser.Game(config);
