import test from 'node:test';
import assert from 'node:assert/strict';
import {compareLines,DIFF_LIMITS} from '../code-compare.js';
test('identical and empty versions',()=>{assert.equal(compareLines('REPORT z.','REPORT z.').unchanged,1);assert.deepEqual(compareLines('','').rows,[]);});
test('addition and deletion retain line numbers',()=>{let d=compareLines('A\nB\nC','A\nX\nC\nD');assert.equal(d.added,2);assert.equal(d.removed,1);assert.equal(d.unchanged,2);assert.deepEqual(d.rows.filter(x=>x.kind==='add').map(x=>x.newLine),[2,4]);assert.equal(d.rows.find(x=>x.kind==='remove').oldLine,2);});
test('CRLF normalization and optional whitespace do not change interior spaces',()=>{assert.equal(compareLines(' A\r\nB','A\nB',{ignoreWhitespace:true}).added,0);assert.equal(compareLines("WRITE 'a b'.","WRITE 'ab'.",{ignoreWhitespace:true}).added,1);assert.equal(compareLines(' A','A').removed,1);});
test('large changed blocks are explicitly marked and preserve all lines',()=>{const a=Array.from({length:1500},(_,i)=>'a'+i).join('\n'),b=Array.from({length:1500},(_,i)=>'b'+i).join('\n');let d=compareLines(a,b);assert.equal(d.coarse,true);assert.equal(d.added,1500);assert.equal(d.removed,1500);});
test('oversize input is rejected rather than truncated',()=>assert.throws(()=>compareLines('x'.repeat(DIFF_LIMITS.characters+1),''),/characters/));
test('literal HTML is not rewritten and input reconstruction matches',()=>{let a='A\n<script>\nC',b='A\n<tag>\nC';let d=compareLines(a,b);assert.equal(d.rows.filter(x=>x.oldLine!==null).map(x=>x.oldText).join('\n'),a);assert.equal(d.rows.filter(x=>x.newLine!==null).map(x=>x.newText).join('\n'),b);});
