import './images.css'
import './images-form.css'

import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { PageLoader } from '@/components/page-loader'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { $gatewayState } from '@/store/session'

import { ImageConnection } from './image-connection'
import { ImageHistory } from './image-history'
import { ImageOptionsPanel } from './image-options'
import { ImagePrompt } from './image-prompt'
import { ImageStage } from './image-stage'
import {
  $imageError,
  $imageMask,
  $imageProvider,
  $imageRecords,
  $imageReferences,
  $imagesLoaded,
  $shownImage,
  editFrom,
  loadImages
} from './images-store'
import { MaskEditor } from './mask-editor'

/** Make and edit images with the user's own image deployment, with every setting it takes. */
export function ImagesView() {
  const loaded = useStore($imagesLoaded)
  const provider = useStore($imageProvider)
  const records = useStore($imageRecords)
  const references = useStore($imageReferences)
  const shownId = useStore($shownImage)
  const error = useStore($imageError)
  const connected = useStore($gatewayState) === 'open'
  const [connecting, setConnecting] = useState(false)
  const [masking, setMasking] = useState<null | string>(null)
  const record = records.find(item => item.id === shownId) ?? records[0] ?? null

  useEffect(() => {
    if (connected) {
      void loadImages()
    }
  }, [connected])

  if (!loaded) {
    return <PageLoader label="Loading images" />
  }

  if (!provider) {
    return <p className="image-empty">{error ?? 'No image provider is installed.'}</p>
  }

  return (
    <div className="images-page" data-page-surface="">
      <div className="images-main">
        <header>
          <h1>Images</h1>
          {provider.configured && (
            <Button onClick={() => setConnecting(true)} size="sm" variant="ghost">
              Connection
            </Button>
          )}
        </header>
        {provider.configured ? (
          <>
            {masking ? (
              <MaskEditor
                key={masking}
                onCancel={() => setMasking(null)}
                onDone={mask => {
                  if (references[0]?.source === masking) {
                    $imageMask.set(mask)
                  } else {
                    editFrom(masking, mask)
                  }

                  setMasking(null)
                }}
                source={masking}
              />
            ) : (
              <ImageStage onMask={setMasking} record={record} />
            )}
            <ImageOptionsPanel />
            <ImagePrompt onMask={setMasking} />
          </>
        ) : (
          <div className="images-setup">
            <h2>Connect your image model</h2>
            <p>Use a gpt-image deployment from Azure AI Foundry. Your key stays on this computer.</p>
            <ImageConnection />
          </div>
        )}
      </div>
      <ImageHistory shown={record?.id ?? null} />
      <Dialog onOpenChange={setConnecting} open={connecting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Image connection</DialogTitle>
          </DialogHeader>
          <ImageConnection />
        </DialogContent>
      </Dialog>
    </div>
  )
}
