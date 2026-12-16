" vim keeps undo and view files as persistent data and swap and backup files as transient state; the split is vim's
" own ($VIMRUNTIME/xdg.vim), and the repo ships the dirs it does not create
let s:data = empty($XDG_DATA_HOME) ? $HOME . '/.local/share' : $XDG_DATA_HOME
let s:state = empty($XDG_STATE_HOME) ? $HOME . '/.local/state' : $XDG_STATE_HOME

" Undo can't be left in the same dir as the edited file because we may not have writing permission there
let &undodir = s:data . '/vim/undo'
let &viewdir = s:data . '/vim/view' " vim creates this one
let &backupdir = s:state . '/vim/backup//' " For tilde files
let &directory = s:state . '/vim/swap//' " for swp files
