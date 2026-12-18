import test from 'node:test'
import assert from 'node:assert/strict'
import { runningImage } from './updater.js'

const id='a'.repeat(64),previous='sha256:'+'b'.repeat(64)
const image='sub2api-docs-docs',pg='postgres:18-alpine'
const info=`${image} ${previous} sub2api-docs docs`

function inspect(images,metadata=info,container=id){
  return runningImage((...args)=>{
    if(args[0]==='inspect'){
      assert.equal(args.at(-1),id)
      return metadata
    }
    assert.equal(args[0],'compose')
    assert.equal(args.at(-1),'docs')
    if(args.at(-3)==='ps')return container
    assert.deepEqual(args.slice(-3),['config','--images','docs'])
    return images
  })
}

test('selects only the running docs service regardless of dependency order',()=>{
  for(const list of [image,`${pg}\n${image}`,`${image}\r\n${pg}`,`other-docs\n${pg}\n${image}`]){
    assert.deepEqual(inspect(list),{image,previous})
  }
})

test('rejects ambiguous, missing, retagged or mismatched targets before any write',()=>{
  for(const list of ['',pg,`${image}:v1`,`${image}\n${image}`])assert.throws(()=>inspect(list),/matching docs/)
  for(const ids of ['',`${id}\n${id}`])assert.throws(()=>inspect(image,info,ids),/one running/)
  for(const invalid of [info.replace(image,pg),info.replace(' docs',' tickets'),info.replace(previous,'bad'),
    info.replace(' sub2api-docs ',' wrong-project '),info.replace(image,`${image}:v1`)]){
    assert.throws(()=>inspect(image,invalid),/Unexpected docs/)
  }
})
