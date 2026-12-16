" vim's defaults put undo, swap and backup files next to the edited file and under ~/tmp, and viminfo in $HOME;
" only 'viewdir' already lands in $XDG_CONFIG_HOME/vim, so it is the one left alone
let s:data = empty($XDG_DATA_HOME) ? $HOME . '/.local/share' : $XDG_DATA_HOME
let s:state = empty($XDG_STATE_HOME) ? $HOME . '/.local/state' : $XDG_STATE_HOME

" Undo can't be left in the same dir as the edited file because we may not have writing permission there
let &undodir = s:data . '/vim/undo'
let &backupdir = s:state . '/vim/backup//' " For tilde files
let &directory = s:state . '/vim/swap//' " for swp files
let &viminfofile = s:state . '/vim/viminfo'
