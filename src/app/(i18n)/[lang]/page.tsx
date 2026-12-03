import Header from '@/components/layout/Header'
import Footer from '@/components/layout/Footer'
import Hero from '@/components/sections/Hero'
import MusicSection from '@/components/sections/Music'
import SoftwareSection from '@/components/sections/Software'
import WritingSection from '@/components/sections/Writing'
import AboutSection from '@/components/sections/About'
import { notFound } from 'next/navigation'
import { getDictionary, isLocale } from '@/dictionaries'

export default async function Home({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<React.ReactNode> {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const dict = await getDictionary(lang)

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary"
      >
        {dict.nav.skip}
      </a>
      <Header lang={lang} dict={dict} />
      <main id="content" className="flex-1">
        <Hero lang={lang} dict={dict} />
        <MusicSection lang={lang} dict={dict.music} images={dict.images} />
        <SoftwareSection lang={lang} dict={dict.software} images={dict.images} />
        <WritingSection lang={lang} dict={dict.writing} />
        <AboutSection dict={dict.about} imageAlt={dict.images.penguinAlt} />
      </main>
      <Footer lang={lang} dict={dict} />
    </>
  )
}
