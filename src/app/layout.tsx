import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'CloudNotes · Tus ideas, en su sitio',description:'Tu espacio privado de notas, libretas e ideas.'};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="es"><body>{children}</body></html>;}
