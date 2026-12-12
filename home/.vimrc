"syntax highlighting
syntax on
filetype plugin indent on

"show the line numbers
set nu
" set rnu

" get the current line highlighted
set cul " set cursorline

"remove vi compatibility
set nocompatible

"make it so that vim doesn't warn us about moving from an unchanged buffer
set hidden

"make sure we don't highlight / search results
" set nohlsearch

"make tabs and newlines visible
set list
set listchars=tab:▸\ ,eol:¬

" width of a tab
set expandtab
set tabstop=2
set shiftwidth=2

"completion hint in command mode
set wildmenu
set wildmode=list:longest,full
set wildignore=*.o,*.obj,*.la,*.lo,*.so,*.pyc,*.pyo,*.jpg,*.png,*.gif

" On MacOS the default backspace option is messed up
set backspace=indent,eol,start

" Airline options
"make sure airline is opened by default
set laststatus=2

" Undo can't be left in the same dir as the edited file because we may not
" have writing permission there
set undodir=$HOME/.vim/undo
set undofile

" Stop cluttering cwd with swap and tilde files
set backupdir=$HOME/.vim/backup//,/tmp//,. " For tilde files"
set directory=$HOME/.vim/backup//,/tmp//,. " for swp files"
" For Unix and Win32, if a directory ends in two path separators, the swap
" file name will be built from the complete path to the file with all path
" separators substituted to percent '%' signs. This will ensure file name
" uniqueness in the preserve directory

" pass edits secrets in /dev/shm; keep them out of undo, swap, backup and viminfo/shada files
augroup redact_shm
  autocmd!
  autocmd BufNewFile,BufReadPre /dev/shm/* setlocal noundofile noswapfile nobackup nowritebackup
  autocmd BufNewFile,BufReadPre /dev/shm/* execute has('nvim') ? 'set shada=' : 'set viminfo='
augroup END

" Folding options
" get folding signs space
set foldcolumn=3

" Save and load folds automatically
set viewoptions-=options
" https://vi.stackexchange.com/questions/11903/working-directory-different-than-current-file-directory
" restore_view plugin related - prevent unnecessary pwd changes
set viewoptions-=curdir

" stop creating annoying tilde files
set nobackup
set nowritebackup
" alternatively, you could change the directory in which tilde files are stored
" set backupdir=~/.vim/backup

" NVIM_NOEXRC lets scripted runs from inside a project skip its local config
if empty($NVIM_NOEXRC)
  set exrc
endif

let mapleader=' '

no <s-down> ddp
no <s-up> ddkP

" Unmap the arrow keys (useful for practice)
"no <up> <Nop>
"no <down> <Nop>
"no <left> <Nop>
"no <right> <Nop>
"ino <down> <Nop>
"ino <left> <Nop>
"ino <right> <Nop>
"ino <up> <Nop>
"vno <down> <Nop>
"vno <left> <Nop>
"vno <right> <Nop>
"vno <up> <Nop>

"I really hate that things don't auto-center
" nnoremap G Gzz
" nnoremap n nzz
" nnoremap N Nzz
" nnoremap * *zz
" nnoremap # #zz
" nnoremap } }zz
" nnoremap { {zz
" nnoremap ) )zz
" nnoremap ( (zz
" nnoremap <C-f> <C-f>zz
" nnoremap <C-b> <C-b>zz
set scrolloff=999 " this is more reliable than calling zz after move operations
" 'scrolloff' alone stops centering at the last screen; Nvim 0.13 and Vim 9.2 keep it centered there too
if exists('+scrolloffpad')
  set scrolloffpad=1
  " a terminal's cursor sits on the last line, where padding keeps the output centred and scrolling on every line;
  " Vim spells the event TerminalWinOpen, Neovim TermOpen
  augroup terminal_scrolloffpad
    autocmd!
    if exists('##TerminalWinOpen')
      autocmd TerminalWinOpen * setlocal scrolloffpad=0
    endif
    if exists('##TermOpen')
      autocmd TermOpen * setlocal scrolloffpad=0
    endif
  augroup END
endif

" https://stackoverflow.com/questions/8316139/how-to-set-the-default-to-unfolded-when-you-open-a-file
set foldlevelstart=99

" see CTRL-^
" see help expand (or run :echo expand("#"))
" # is the alternate file name
" nnoremap <silent> <leader>g <cmd>b#<CR>
nnoremap <silent> <leader><cr> <C-^>

"This unsets the "last search pattern" register by hitting return
nnoremap <silent> <esc> <cmd>noh<CR>

" nnoremap <silent> <Space><Space> @=(foldlevel('.')?'za':"\<Space>\<Space>")<CR>
" vnoremap <Space> zf

nnoremap <silent> <leader>rm <cmd>call delete(expand('%')) \| execute('bdelete!')<CR>

nnoremap <silent> =j <cmd>%!python -m json.tool<CR>
nnoremap <silent> =x <cmd>%!xmllint --format -<CR>

function! CopyCurrentFileToClipboard() abort
  let @+=@%
  let @"=@%
endfunction

" https://github.com/vim/vim/issues/8094
com -bar -nargs=? -range=1 -addr=windows Resize exe Resize(<q-mods>, <q-count>, <q-args>)
fu! Resize(mods = '', count = '', args = '')
    let new_args = a:args
    if a:args =~ '\d\+%'
        let what = a:mods =~ 'vertical' ? &columns : &lines
        let Rep = {m -> m[1]->str2nr() * what / 100}
        let new_args = a:args->substitute('\(\d\+\)%', Rep, '')
    endif
    return a:mods .. ' :' .. a:count .. 'resize ' .. new_args
endfu

nmap <silent><expr> <leader>cf CopyCurrentFileToClipboard()

"Custom commands
command -bang Q qall<bang>

" Run xrdb whenever Xdefaults or Xresources are updated.
autocmd BufWritePost *Xresources,*Xdefaults !xrdb %

let g:toggle_prefix = '\'

" manually enable them if needed
let g:gutentags_enabled=0
