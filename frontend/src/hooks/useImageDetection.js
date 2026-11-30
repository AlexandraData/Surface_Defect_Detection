import { useEffect, useState } from 'react'
import { predict } from '../api'
import { ALLOWED_TYPES, MAX_BYTES } from '../classes'

// Shared by the pages that let the user pick an image and run the detector on it:
// checks the file, calls the API once (low threshold) and holds the result.
// `initial` = { file, result } of an image that was already detected on another page
// (Inspect -> "Ask a follow-up"). It is used as it is: no second detection, no second saved analysis.
export default function useImageDetection(initial = null) {
  const [imageUrl, setImageUrl] = useState(null)
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null) // response of POST /predict
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  // Free the temporary URL of the previous image.
  useEffect(() => {
    return () => {
      if (imageUrl?.startsWith('blob:')) URL.revokeObjectURL(imageUrl)
    }
  }, [imageUrl])

  // Take over an image from another page. Done in an effect (not in the initial state) so that
  // React's development double-run creates the URL again after the first one was freed.
  useEffect(() => {
    if (!initial?.file || !initial?.result) return
    setImageUrl(URL.createObjectURL(initial.file))
    setFile(initial.file)
    setResult(initial.result)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on first appearance
  }, [])

  const handleFile = async (picked) => {
    setError(null)
    if (!ALLOWED_TYPES.includes(picked.type)) {
      setError('Please choose a JPEG, PNG or BMP image.')
      return
    }
    if (picked.size > MAX_BYTES) {
      setError('That file is larger than 5 MB.')
      return
    }

    setImageUrl(URL.createObjectURL(picked))
    setFile(picked)
    setResult(null)
    setLoading(true)
    try {
      setResult(await predict(picked))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  // Example buttons: fetch the bundled image and send it through the same path as an upload.
  const handleExample = async (example) => {
    try {
      const blob = await (await fetch(example.url)).blob()
      await handleFile(new File([blob], `${example.name}.jpg`, { type: blob.type || 'image/jpeg' }))
    } catch {
      setError('Could not load the example image.')
    }
  }

  const reset = () => {
    setImageUrl(null)
    setFile(null)
    setResult(null)
    setError(null)
  }

  return { imageUrl, file, fileName: file?.name ?? null, result, loading, error, handleFile, handleExample, reset }
}
