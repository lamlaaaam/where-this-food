import './styles.css'
import { Game } from './game/game'
import { startMusic } from './ui/music'

const root = document.getElementById('app')
if (!root) throw new Error('Missing #app element')

const game = new Game(root)
void game.boot()
startMusic()
