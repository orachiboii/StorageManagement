import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'

type Box = { id: string; name: string; location: string; notes: string | null }
type Item = {
  id: string; box_id: string; name: string; category: string
  subcategory: string | null; tags: string[]; quantity_total: number
  quantity_in_use: number; notes: string | null; photo_path: string | null
}
type BoxForm = { name: string; location: string; notes: string }
type ItemForm = {
  box_id: string; name: string; category: string; subcategory: string
  tags: string; quantity_total: string; quantity_in_use: string; notes: string
}
type Props = {
  client: SupabaseClient; session: Session; onSignOut: () => Promise<void>
  signingOut: boolean; authError: string | null
}

const emptyBox: BoxForm = { name: '', location: '', notes: '' }
const emptyItem: ItemForm = {
  box_id: '', name: '', category: '', subcategory: '', tags: '',
  quantity_total: '1', quantity_in_use: '0', notes: '',
}
const bucket = 'inventory-photos'
const boxFields = 'id,name,location,notes'
const itemFields = 'id,box_id,name,category,subcategory,tags,quantity_total,quantity_in_use,notes,photo_path'

function replaceByName<T extends { id: string; name: string }>(entries: T[], entry: T): T[] {
  return [...entries.filter(existing => existing.id !== entry.id), entry]
    .sort((a, b) => a.name.localeCompare(b.name))
}

function BoxIllustration() {
  return <svg className="box-illustration" viewBox="0 0 160 140" fill="none" aria-hidden="true">
    <path d="M25 51 80 28l55 23v58l-55 25-55-25V51Z" fill="#E8BE81" stroke="#8D613D" strokeWidth="3" strokeLinejoin="round" />
    <path d="m25 51 55 25 55-25M80 76v58" stroke="#8D613D" strokeWidth="3" strokeLinejoin="round" />
    <path d="M25 51 12 31 66 8l14 20M135 51l13-20L94 8 80 28" fill="#F6D6A7" stroke="#8D613D" strokeWidth="3" strokeLinejoin="round" />
    <path d="m80 28 55 23-55 25-55-25 55-23Z" fill="#F2CC94" stroke="#8D613D" strokeWidth="3" strokeLinejoin="round" />
  </svg>
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message) : String(error)
}

async function compressedPhoto(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP image. Convert other formats before uploading.')
  }
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare the image on this device.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not compress the image.')), 'image/jpeg', 0.85)
    })
    if (blob.size > 10 * 1024 * 1024) throw new Error('The compressed photo exceeds the 10 MiB limit.')
    return blob
  } finally {
    image.close()
  }
}

export default function Inventory({ client, session, onSignOut, signingOut, authError }: Props) {
  const [boxes, setBoxes] = useState<Box[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'box-form' | 'item-form'>('list')
  const [search, setSearch] = useState('')
  const [boxEditing, setBoxEditing] = useState<string | null>(null)
  const [itemEditing, setItemEditing] = useState<string | null>(null)
  const [boxForm, setBoxForm] = useState<BoxForm>(emptyBox)
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItem)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [photoInputKey, setPhotoInputKey] = useState(0)
  const listRef = useRef<HTMLElement>(null)

  const refresh = useCallback(async () => {
    const [boxResult, itemResult] = await Promise.all([
      client.from('boxes').select(boxFields).order('name'),
      client.from('items').select(itemFields).order('name'),
    ])
    if (boxResult.error) throw boxResult.error
    if (itemResult.error) throw itemResult.error
    const nextItems: Item[] = itemResult.data
    setBoxes(boxResult.data)
    setItems(nextItems)
    setHasLoaded(true)
    const withPhotos = nextItems.filter(item => item.photo_path)
    if (!withPhotos.length) {
      setPhotos({})
      return
    }
    const { data, error: photoError } = await client.storage.from(bucket)
      .createSignedUrls(withPhotos.map(item => item.photo_path!), 3600)
    if (photoError) {
      setPhotos({})
      throw new Error('Inventory loaded, but photos could not be displayed. Refresh to retry.')
    }
    const urls = new Map(data.filter(result => !result.error && result.path && result.signedUrl)
      .map(result => [result.path, result.signedUrl]))
    setPhotos(Object.fromEntries(withPhotos.flatMap(item => {
      const url = urls.get(item.photo_path)
      return url ? [[item.id, url]] : []
    })))
    if (withPhotos.some(item => !urls.get(item.photo_path)))
      throw new Error('Inventory loaded, but one or more photos could not be displayed. Refresh to retry.')
  }, [client])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(refresh).catch((err: unknown) => {
      if (active) setError(`Could not load inventory: ${message(err)}`)
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [refresh])

  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview) }, [photoPreview])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function retryLoad() {
    setLoading(true); setError(null)
    try { await refresh() } catch (err) { setError(`Could not load inventory: ${message(err)}`) }
    finally { setLoading(false) }
  }

  function startBox(box?: Box) {
    setBoxEditing(box?.id ?? null)
    setBoxForm(box ? { name: box.name, location: box.location, notes: box.notes ?? '' } : emptyBox)
    setView('box-form')
    setError(null)
    setNotice(null)
  }

  function startItem(item?: Item) {
    setItemEditing(item?.id ?? null)
    setItemForm(item ? {
      box_id: item.box_id, name: item.name, category: item.category,
      subcategory: item.subcategory ?? '', tags: item.tags.join(', '), quantity_total: String(item.quantity_total),
      quantity_in_use: String(item.quantity_in_use), notes: item.notes ?? '',
    } : { ...emptyItem, box_id: selectedBoxId ?? '' })
    setPhoto(null)
    setPhotoPreview(null)
    setPhotoInputKey(value => value + 1)
    setView('item-form')
    setError(null)
    setNotice(null)
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setPhoto(file)
    setPhotoPreview(URL.createObjectURL(file))
    setPhotoInputKey(value => value + 1)
  }

  async function saveBox(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(null); setNotice(null)
    try {
      const values = {
        name: boxForm.name.trim(), location: boxForm.location.trim(),
        notes: boxForm.notes.trim() || null,
      }
      if (!values.name || !values.location) throw new Error('Box name and location are required.')
      const result = boxEditing
        ? await client.from('boxes').update(values).eq('id', boxEditing).select(boxFields).single()
        : await client.from('boxes').insert(values).select(boxFields).single()
      if (result.error) throw result.error
      setBoxes(current => replaceByName(current, result.data))
      setView('list')
      setSearch('')
      setNotice(`Box "${result.data.name}" ${boxEditing ? 'updated' : 'created'}.`)
    } catch (err) {
      setError(`Could not save box: ${message(err)}`)
    } finally { setBusy(false) }
  }

  async function deleteBox(box: Box) {
    if (!window.confirm(`Delete box ${box.name} (${box.location})? Boxes containing items cannot be deleted.`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const { error: deleteError } = await client.from('boxes').delete().eq('id', box.id).select('id').single()
      if (deleteError) throw deleteError
      setBoxes(current => current.filter(entry => entry.id !== box.id))
      if (selectedBoxId === box.id) setSelectedBoxId(null)
      setNotice(`Box "${box.name}" deleted.`)
    } catch (err) {
      setError(`Could not delete box. Move or delete its items first. ${message(err)}`)
    } finally { setBusy(false) }
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError(null); setNotice(null)
    let newPath: string | null = null
    let saved = false
    let writeAttempted = false
    let writeRejected = false
    try {
      const total = Number(itemForm.quantity_total)
      const inUse = Number(itemForm.quantity_in_use)
      if (!itemForm.name.trim() || !itemForm.category.trim() || !itemForm.box_id)
        throw new Error('Item name, category, and home box are required.')
      if (!Number.isInteger(total) || total < 1 || !Number.isInteger(inUse) || inUse < 0 || inUse > total)
        throw new Error('Enter a total of at least 1 and an in-use quantity between 0 and the total.')
      const id = itemEditing ?? crypto.randomUUID()
      const oldPath = items.find(item => item.id === itemEditing)?.photo_path ?? null
      if (!photo && !oldPath) throw new Error('An item picture is required.')
      if (photo) {
        const blob = await compressedPhoto(photo)
        newPath = `${session.user.id}/items/${id}/${crypto.randomUUID()}.jpg`
        const { error: uploadError } = await client.storage.from(bucket).upload(newPath, blob, { contentType: 'image/jpeg' })
        if (uploadError) throw uploadError
      }
      const values = {
        box_id: itemForm.box_id, name: itemForm.name.trim(),
        category: itemForm.category.trim(), subcategory: itemForm.subcategory.trim() || null,
        tags: itemForm.tags.split(',').map(tag => tag.trim()).filter(Boolean), quantity_total: total,
        quantity_in_use: inUse, notes: itemForm.notes.trim() || null,
        photo_path: newPath ?? oldPath,
      }
      writeAttempted = true
      const result = itemEditing
        ? await client.from('items').update(values).eq('id', id).select(itemFields).single()
        : await client.from('items').insert({ ...values, id }).select(itemFields).single()
      if (result.error) {
        writeRejected = Boolean(result.error.code)
        throw result.error
      }
      saved = true
      setItems(current => replaceByName(current, result.data))
      setView('list')
      setSearch('')
      setPhoto(null)
      setPhotoPreview(null)
      setNotice(`Item "${result.data.name}" ${itemEditing ? 'updated' : 'created'}.`)
      if (newPath) {
        setPhotos(current => {
          const next = { ...current }
          delete next[id]
          return next
        })
        const path = newPath
        const tasks = [
          (async () => {
            const { data, error: photoError } = await client.storage.from(bucket).createSignedUrl(path, 3600)
            if (photoError) throw photoError
            setPhotos(current => ({ ...current, [id]: data.signedUrl }))
          })(),
          ...(oldPath ? [(async () => {
            const { error: cleanupError } = await client.storage.from(bucket).remove([oldPath])
            if (cleanupError) throw cleanupError
          })()] : []),
        ]
        const results = await Promise.allSettled(tasks)
        const errors: string[] = []
        if (results[0].status === 'rejected')
          errors.push(`The photo could not be displayed; refresh to retry: ${message(results[0].reason)}`)
        if (results[1]?.status === 'rejected')
          errors.push(`The old photo could not be removed (${oldPath}): ${message(results[1].reason)}`)
        if (errors.length) setError(`Item saved. ${errors.join(' ')}`)
      }
    } catch (err) {
      let cleanupMessage = ''
      if (newPath && !saved) {
        if (writeAttempted && !writeRejected) {
          cleanupMessage = ` The save result is uncertain; check the item and photo ${newPath} before retrying or cleaning up.`
        } else {
          try {
            const { error: cleanupError } = await client.storage.from(bucket).remove([newPath])
            if (cleanupError) throw cleanupError
          } catch (cleanupError) { cleanupMessage = ` Photo cleanup failed; remove ${newPath} manually: ${message(cleanupError)}` }
        }
      }
      setError(`${saved ? 'Item saved, but could not finish processing its photo' : 'Could not save item'}: ${message(err)}.${cleanupMessage}`)
    } finally { setBusy(false) }
  }

  async function deleteItem(item: Item) {
    if (!window.confirm(`Delete ${item.name} and its photo?`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const { error: deleteError } = await client.from('items').delete().eq('id', item.id).select('id').single()
      if (deleteError) throw deleteError
      setItems(current => current.filter(entry => entry.id !== item.id))
      setPhotos(current => {
        const next = { ...current }
        delete next[item.id]
        return next
      })
      setNotice(`Item "${item.name}" deleted.`)
      if (item.photo_path) {
        try {
          const { error: cleanupError } = await client.storage.from(bucket).remove([item.photo_path])
          if (cleanupError) throw cleanupError
        } catch (cleanupError) { setError(`Item deleted, but its photo could not be removed (${item.photo_path}): ${message(cleanupError)}`) }
      }
    } catch (err) { setError(`Could not delete item: ${message(err)}`) }
    finally { setBusy(false) }
  }

  const term = search.trim().toLocaleLowerCase()
  const selectedBox = boxes.find(box => box.id === selectedBoxId)
  const matchingItems = useMemo(() => items.filter(item => {
    const box = boxes.find(entry => entry.id === item.box_id)
    const text = [item.name, box?.name, box?.location, box?.notes, item.category, item.subcategory, item.notes, ...item.tags].join(' ').toLocaleLowerCase()
    return !term || text.includes(term)
  }), [items, boxes, term])
  const matchingBoxes = boxes.filter(box => {
    const text = [box.name, box.location, box.notes].join(' ').toLocaleLowerCase()
    return !term || text.includes(term) || matchingItems.some(item => item.box_id === box.id)
  })
  const boxItems = items.filter(item => item.box_id === selectedBoxId)
  const visibleItems = matchingItems.filter(item => item.box_id === selectedBoxId)
  const globalError = view === 'list' || loading || !hasLoaded ? error || authError : authError

  return (
    <>
      <div className="inventory-header">
        <p className="eyebrow">A PLACE FOR EVERYTHING</p>
        <h1 id="page-title">Your storage</h1>
        <button className="sign-out" disabled={signingOut || busy} onClick={() => void onSignOut()}>
          {signingOut ? 'Signing out...' : 'Sign out'}
        </button>
        <p>All your things, thoughtfully organized.</p>
      </div>
      <label className="search-bar">
        <span className="search-icon" aria-hidden="true">⌕</span>
        <span className="sr-only">Search boxes and items</span>
        <input type="search" placeholder="Search boxes, items, categories..." value={search}
          onChange={event => setSearch(event.target.value)} />
      </label>
      {globalError && <p className="error" role="alert">{globalError}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
      {loading ? <p>Loading inventory...</p> : !hasLoaded ? (
        <button className="secondary" onClick={() => void retryLoad()}>Retry loading inventory</button>
      ) : view === 'box-form' ? (
        <section className="editor">
          <button type="button" className="back-link" disabled={busy} onClick={() => { setView('list'); setError(null) }}>← Back to boxes</button>
          <h2>{boxEditing ? 'Edit box' : 'Add a box'}</h2>
          <p>Give your box a name and a place to call home.</p>
          <p className="required-note"><span aria-hidden="true">*</span> Required fields</p>
          <form onSubmit={event => void saveBox(event)}>
            <div className="form-grid">
              <label>Box name <span className="required">*</span><input required value={boxForm.name} onChange={event => setBoxForm({ ...boxForm, name: event.target.value })} /></label>
              <label>Location <span className="required">*</span><input required value={boxForm.location} onChange={event => setBoxForm({ ...boxForm, location: event.target.value })} /></label>
              <label>Notes<textarea value={boxForm.notes} onChange={event => setBoxForm({ ...boxForm, notes: event.target.value })} /></label>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions"><button disabled={busy}>Save box</button><button type="button" className="secondary" disabled={busy} onClick={() => { setView('list'); setError(null) }}>Cancel</button></div>
          </form>
        </section>
      ) : view === 'item-form' ? (
        <section className="editor">
          <button type="button" className="back-link" disabled={busy} onClick={() => { setView('list'); setPhoto(null); setPhotoPreview(null); setError(null) }}>← Back to items</button>
          <h2>{itemEditing ? 'Edit item' : 'Add an item'}</h2>
          <p>Keep the details of your things in one place.</p>
          <p className="required-note"><span aria-hidden="true">*</span> Required fields</p>
          <form onSubmit={event => void saveItem(event)}>
            <div className="form-grid">
              <label>Item name <span className="required">*</span><input required value={itemForm.name} onChange={event => setItemForm({ ...itemForm, name: event.target.value })} /></label>
              <label>Home box <span className="required">*</span><select required value={itemForm.box_id} onChange={event => setItemForm({ ...itemForm, box_id: event.target.value })}>
                <option value="">Select a box</option>{boxes.map(box => <option key={box.id} value={box.id}>{box.name} — {box.location}</option>)}</select></label>
              <label>Category <span className="required">*</span><input required value={itemForm.category} onChange={event => setItemForm({ ...itemForm, category: event.target.value })} /></label>
              <label>Subcategory<input value={itemForm.subcategory} onChange={event => setItemForm({ ...itemForm, subcategory: event.target.value })} /></label>
              <label>Tags (comma-separated)<input value={itemForm.tags} onChange={event => setItemForm({ ...itemForm, tags: event.target.value })} /></label>
              <label>Total quantity <span className="required">*</span><input type="number" min="1" step="1" required value={itemForm.quantity_total} onChange={event => setItemForm({ ...itemForm, quantity_total: event.target.value })} /></label>
              <label>Quantity in use <span className="required">*</span><input type="number" min="0" step="1" required value={itemForm.quantity_in_use} onChange={event => setItemForm({ ...itemForm, quantity_in_use: event.target.value })} /></label>
              <label>Notes<textarea value={itemForm.notes} onChange={event => setItemForm({ ...itemForm, notes: event.target.value })} /></label>
            </div>
            <fieldset className="photo-fields">
              <legend>Item picture <span className="required">*</span></legend>
              <p>Take or choose a JPEG, PNG, or WebP photo.</p>
              <div className="form-grid">
                <label className="photo-choice"><input className="photo-input" key={`camera-${photoInputKey}`} type="file" accept="image/*" capture="environment" disabled={busy} onChange={selectPhoto} /><span>Take a photo</span></label>
                <label className="photo-choice"><input className="photo-input" key={`gallery-${photoInputKey}`} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={selectPhoto} /><span>Choose a photo</span></label>
              </div>
              {(photoPreview || (itemEditing && photos[itemEditing])) && <img className="photo-preview" src={photoPreview || (itemEditing ? photos[itemEditing] : undefined)} alt={photo ? 'Selected photo preview' : 'Current item photo'} />}
              {!photo && itemEditing && items.find(item => item.id === itemEditing)?.photo_path && <p>Your current picture will be kept unless you choose another.</p>}
            </fieldset>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions"><button disabled={busy}>Save item</button><button type="button" className="secondary" disabled={busy} onClick={() => { setView('list'); setPhoto(null); setPhotoPreview(null); setError(null) }}>Cancel</button></div>
          </form>
        </section>
      ) : selectedBoxId && selectedBox ? (
        <section ref={listRef}>
          <button className="back-link" disabled={busy} onClick={() => { setSelectedBoxId(null); setSearch(''); setNotice(null); setError(null) }}>← All boxes</button>
          <div className="section-heading"><div><p className="eyebrow">INSIDE YOUR BOX</p><h2>{selectedBox.name}</h2><p>{selectedBox.location}{selectedBox.notes ? ` · ${selectedBox.notes}` : ''}</p></div></div>
          {!boxItems.length && <div className="empty-state"><BoxIllustration /><h3>No items yet.</h3><p>Add an item to get started.</p></div>}
          {boxItems.length > 0 && !visibleItems.length && <p className="no-results">No items match your search.</p>}
          <div className={`inventory-grid ${!boxItems.length ? 'empty-grid' : ''}`}>
            {visibleItems.map(item => <article className="inventory-card item-card" key={item.id}>
                <div className="item-visual">{photos[item.id] ? <img className="item-photo" src={photos[item.id]} alt={`Photo of ${item.name}`} /> : <span className="photo-placeholder">{item.photo_path ? 'Photo unavailable' : 'No photo'}</span>}</div>
                <p className="eyebrow">{item.category}{item.subcategory ? ` > ${item.subcategory}` : ''}</p><h3>{item.name}</h3>
                <p>{item.quantity_total - item.quantity_in_use} packed · {item.quantity_in_use} in use</p>
                <p>Tags: {item.tags.join(', ')}</p>
                <div className="card-actions"><button disabled={busy} onClick={() => startItem(item)} aria-label={`Edit ${item.name}`}>Edit</button>
                  <button disabled={busy} onClick={() => void deleteItem(item)} aria-label={`Delete ${item.name}`}>Delete</button></div>
              </article>)}
            <button className="add-tile" disabled={busy} onClick={() => startItem()}><span className="plus" aria-hidden="true">+</span><span>Add item</span></button>
          </div>
        </section>
      ) : (
        <section ref={listRef}>
          <div className="section-heading"><div><p className="eyebrow">YOUR COLLECTION</p><h2>My boxes</h2><p>Everything has a place.</p></div><span className="count">{boxes.length} {boxes.length === 1 ? 'BOX' : 'BOXES'}</span></div>
          {!boxes.length && <div className="empty-state"><BoxIllustration /><h3>No boxes yet.</h3><p>Add a box to get started.</p></div>}
          {boxes.length > 0 && !matchingBoxes.length && <p className="no-results">No boxes or items match your search.</p>}
          <div className={`inventory-grid ${!boxes.length ? 'empty-grid' : ''}`}>
            {matchingBoxes.map(box => <article className="inventory-card box-card" key={box.id}>
              <button className="box-open" disabled={busy} onClick={() => { setSelectedBoxId(box.id); setNotice(null); setError(null) }} aria-label={`Open ${box.name}`}>
                <span className="box-visual"><BoxIllustration /></span>
                <span className="box-name">{box.name}</span>
              </button>
              <div className="card-actions"><button disabled={busy} onClick={() => startBox(box)} aria-label={`Edit ${box.name}`}>Edit</button>
                <button disabled={busy} onClick={() => void deleteBox(box)} aria-label={`Delete ${box.name}`}>Delete</button></div>
            </article>)}
            <button className="add-tile" disabled={busy} onClick={() => startBox()}><span className="plus" aria-hidden="true">+</span><span>Add box</span></button>
          </div>
        </section>
      )}
      {!loading && hasLoaded && view === 'list' &&
        <button type="button" className="scroll-to-list" onClick={() => listRef.current?.scrollIntoView()}>
          ↑ Top of list
        </button>}
    </>
  )
}
