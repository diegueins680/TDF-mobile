{-# LANGUAGE OverloadedStrings #-}
import qualified Data.ByteString.Char8 as BS
import qualified Network.Wai.Handler.Warp as Warp
import System.Environment (getEnv)
import TDF.Config (loadConfig)
import TDF.DB (Env(..), makePool)
import TDF.Server (mkApp)
main = do
  conn <- getEnv "TEST_DB"
  pool <- makePool (BS.pack conn)
  cfg <- loadConfig
  Warp.runSettings (Warp.setHost "127.0.0.1" $ Warp.setPort 18128 Warp.defaultSettings) (mkApp (Env pool cfg))
